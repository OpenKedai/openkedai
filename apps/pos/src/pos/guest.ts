import type { HubClient } from "@openkedai/api-client";
import { type AnyEvent, type Money, type Order, orderBill } from "@openkedai/core";
import { getLocalSetting, listPrinters, setLocalSetting } from "@openkedai/db";
import { tableCodeSlipJob } from "@openkedai/escpos";
import { isoWithOffset } from "@openkedai/events";
import type { GuestStatus, SittingCode, StaffGuestRequest } from "@openkedai/sync";
import { currentOutlet, type PosContext, scopeOf } from "./context";
import { getOrder } from "./orders";
import { type Printing, printKitchenLines, receiptTranslator } from "./printing";
import { floorState } from "./tables";

/**
 * QR orders on the POS (ADR 0028): guests' requests wait on the hub until staff accept or
 * reject them here. Accepting asks the hub, which writes the order events under the staff member;
 * the device stores them at once and prints the kitchen ticket, as Send to kitchen does.
 */
export type GuestApi = Pick<
  HubClient,
  "guest" | "acceptGuestRequest" | "rejectGuestRequest" | "pauseGuest" | "sittingCode"
>;

const PRINTS_HERE = "guest.print_here";
const PRINTED = "guest.printed";
/** How many printed automatic requests a device remembers, so none prints twice. */
const PRINTED_KEPT = 200;

/** Accepts a guest's request and prints its kitchen ticket here. Returns the order. */
export async function acceptGuestRequest(
  ctx: PosContext,
  printing: Printing,
  api: GuestApi,
  request: StaffGuestRequest,
  staffId: string,
): Promise<Order> {
  const accepted = await api.acceptGuestRequest(request.id, staffId);
  // The hub's own copy; storing it here is safe (by id), and it isn't this device's to push.
  await ctx.events.append(accepted.events as AnyEvent[]);
  await rememberPrinted(ctx, [request.id]);
  await printKitchenLines(ctx, printing, accepted.orderId, accepted.request.lineIds ?? []);
  return getOrder(ctx, accepted.orderId);
}

export async function rejectGuestRequest(
  api: GuestApi,
  request: StaffGuestRequest,
  staffId: string,
): Promise<void> {
  await api.rejectGuestRequest(request.id, staffId);
}

/** Whether this device prints the kitchen tickets of QR orders accepted on their own. Off by default. */
export async function guestPrintsHere(ctx: PosContext): Promise<boolean> {
  return (await getLocalSetting(ctx.db, PRINTS_HERE)) === "true";
}

/** Switches it; switched on, it prints from now on, not what `status` already lists. */
export async function setGuestPrintsHere(
  ctx: PosContext,
  on: boolean,
  status?: GuestStatus,
): Promise<void> {
  if (on && status)
    await rememberPrinted(
      ctx,
      status.autoAccepted.map((request) => request.id),
    );
  await setLocalSetting(ctx.db, PRINTS_HERE, on ? "true" : "false");
}

async function printedIds(ctx: PosContext): Promise<string[]> {
  try {
    const stored = JSON.parse((await getLocalSetting(ctx.db, PRINTED)) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

async function rememberPrinted(ctx: PosContext, ids: readonly string[]): Promise<void> {
  const kept = [...new Set([...(await printedIds(ctx)), ...ids])].slice(-PRINTED_KEPT);
  await setLocalSetting(ctx.db, PRINTED, JSON.stringify(kept));
}

/**
 * Prints the kitchen tickets of requests accepted on their own that this device hasn't printed,
 * when it is the one that prints them. A request whose order or lines haven't synced here yet
 * waits for the next call. Returns how many requests were printed.
 */
export async function printAutoAccepted(
  ctx: PosContext,
  printing: Printing,
  status: GuestStatus,
): Promise<number> {
  if (!(await guestPrintsHere(ctx))) return 0;
  const done = new Set(await printedIds(ctx));
  const printed: string[] = [];
  for (const request of status.autoAccepted) {
    if (done.has(request.id) || !request.orderId) continue;
    const order = await getOrder(ctx, request.orderId).catch(() => undefined);
    // Guests ordering again add lines to an order this device already has: wait for those too.
    const lineIds = request.lineIds ?? [];
    if (!order || lineIds.some((id) => !order.lines.some((line) => line.lineId === id))) continue;
    await printKitchenLines(ctx, printing, request.orderId, lineIds);
    printed.push(request.id);
  }
  if (printed.length > 0) await rememberPrinted(ctx, printed);
  return printed.length;
}

/**
 * Starts a sitting at a table and prints its QR slip on this device's receipt printers
 * (ADR 0028). Returns the code, and how many slips were queued: none means no receipt printer,
 * and the screen shows the QR for the guests to scan instead.
 */
export async function printTableCode(
  ctx: PosContext,
  printing: Printing,
  api: GuestApi,
  tableId: string,
  staffId: string,
  /** The table has an open order and these are other guests: they start apart from it. */
  options: { newGuests?: boolean } = {},
): Promise<{ code: SittingCode; printed: number }> {
  const code = await api.sittingCode(tableId, staffId, options);
  const printers = (await listPrinters(ctx.db, { ...scopeOf(ctx), deviceId: ctx.deviceId })).filter(
    (printer) => printer.enabled && printer.roles.includes("receipt"),
  );
  const outlet = await currentOutlet(ctx);
  const t = receiptTranslator(outlet);
  for (const printer of printers) {
    const bytes = tableCodeSlipJob(
      {
        shopName: outlet.name,
        tableName: code.tableName,
        url: code.url,
        autoAccept: code.autoAccept ?? false,
        time: isoWithOffset(ctx.now()),
      },
      { profile: printer.profile, t },
    );
    await printing.queue.enqueue(
      printer.id,
      "receipt",
      printing.t("qr.table", { name: code.tableName }),
      bytes,
    );
  }
  return { code, printed: printers.length };
}

let loading: Promise<GuestStatus | null> = Promise.resolve(null);

/**
 * What the hub says about QR orders now, after printing any accepted on their own that are this
 * device's to print. Calls run one after another, so nothing prints twice. Null when the hub
 * can't be reached (the screens show what they had).
 */
export function loadGuest(
  ctx: PosContext,
  printing: Printing,
  api: GuestApi,
): Promise<GuestStatus | null> {
  loading = loading.then(async () => {
    try {
      const status = await api.guest();
      await printAutoAccepted(ctx, printing, status);
      return status;
    } catch {
      return null;
    }
  });
  return loading;
}

/**
 * What is still open at a table, as this device knows it: before printing a sitting code there,
 * staff say whether these are the same guests or new ones (ADR 0028). Each open order on its
 * own, oldest first (two groups can share a table after new guests); none when it's free.
 */
export async function tableTaken(
  ctx: PosContext,
  tableId: string,
): Promise<{ total: Money; since: string }[]> {
  const state = (await floorState(ctx)).tables.find((candidate) => candidate.table.id === tableId);
  return (state?.orders ?? [])
    .map((order) => ({ total: orderBill(order).total, since: order.opened.at }))
    .sort((a, b) => a.since.localeCompare(b.since));
}
