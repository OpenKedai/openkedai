import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Event, orderBill, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog, saveArea, savePrinter, saveTable } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { describe as decode, PROFILE_58MM, PROFILE_80MM } from "@openkedai/escpos";
import { createEventFactory } from "@openkedai/events";
import { createTranslator } from "@openkedai/i18n";
import type { PrinterConnection, PrinterTransport } from "@openkedai/printer";
import type { GuestAcceptResult, GuestStatus, StaffGuestRequest } from "@openkedai/sync";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import {
  acceptGuestRequest,
  type GuestApi,
  guestPrintsHere,
  printAutoAccepted,
  printTableCode,
  rejectGuestRequest,
  setGuestPrintsHere,
  tableTaken,
} from "./guest";
import { addItem, getOrder, openOrder } from "./orders";
import { createPrintQueue, type Printing } from "./printing";
import { setUp } from "./setup";

const dir = mkdtempSync(join(tmpdir(), "openkedai-guest-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

class FakeTransport implements PrinterTransport {
  jobs: { host: string; text: string }[] = [];
  supports(kind: PrinterConnection["kind"]) {
    return kind === "network";
  }
  async send(connection: PrinterConnection, bytes: Uint8Array) {
    this.jobs.push({
      host: connection.kind === "network" ? connection.host : "",
      text: decode(bytes),
    });
  }
}

let open: OpenDatabase;
let ctx: PosContext;
let staffId: string;
let transport: FakeTransport;
let printing: Printing;
let file = 0;

beforeEach(async () => {
  open = await openDatabase(join(dir, `guest-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Kedai Kopi Aminah",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: true,
  });
  ctx = (await loadPosContext(open.db, open.events, malaysia)) as PosContext;
  staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  transport = new FakeTransport();
  printing = { queue: createPrintQueue(ctx, transport), t: createTranslator("en") };
});
afterEach(() => open.close());

async function printers(roles: ("receipt" | "kitchen")[]) {
  const device = { ...scopeOf(ctx), deviceId: ctx.deviceId };
  if (roles.includes("receipt")) {
    await savePrinter(ctx.db, device, {
      name: "Counter",
      connection: { kind: "network", host: "10.0.0.10", port: 9100 },
      profile: PROFILE_80MM,
      roles: ["receipt"],
      enabled: true,
    });
  }
  if (roles.includes("kitchen")) {
    await savePrinter(ctx.db, device, {
      name: "Kitchen",
      connection: { kind: "network", host: "10.0.0.11", port: 9100 },
      profile: PROFILE_58MM,
      roles: ["kitchen"],
      enabled: true,
    });
  }
}

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await printing.queue.idle();
};

/** What the hub writes when a request is accepted: an order on table 5, sent to the kitchen. */
async function hubEvents(orderId: string, by: string) {
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  const nasi = catalog.products.find((product) => product.name === "Nasi Lemak");
  let seq = 0;
  const create = createEventFactory({
    tenantId: ctx.tenantId,
    outletId: ctx.outletId,
    deviceId: "qr-ordering",
    nextDeviceSeq: () => ++seq,
  });
  const meta = { staffId: by, orderId };
  return [
    create(
      "order.opened",
      {
        channel: "dine_in",
        tableNumber: "5",
        tableId: "t5",
        pricing: "exclusive",
        serviceChargeBasisPoints: 1000,
        serviceChargeBase: "before_tax",
      },
      meta,
    ),
    create(
      "order.item_added",
      {
        lineId: `${orderId}-l1`,
        productId: nasi?.id ?? "",
        name: "Nasi Lemak",
        unitPrice: sen(1290),
        quantity: 2,
        modifiers: [],
        tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
        serviceCharge: true,
        note: "Kurang pedas",
      },
      meta,
    ),
    create("order.sent_to_kitchen", { lineIds: [`${orderId}-l1`] }, meta),
  ] as Event[];
}

const request = (id: string, orderId: string | null = null): StaffGuestRequest => ({
  id,
  status: orderId ? "accepted" : "waiting",
  lines: [],
  total: 2580,
  createdAt: new Date().toISOString(),
  tableId: "t5",
  tableName: "5",
  partyId: "p1",
  auto: orderId !== null,
  orderId,
  lineIds: orderId ? [`${orderId}-l1`] : null,
});

function fakeApi(): GuestApi & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    guest: async () => {
      throw new Error("not used");
    },
    acceptGuestRequest: async (id, by) => {
      calls.push(`accept ${id} ${by}`);
      return {
        request: request(id, "o1"),
        orderId: "o1",
        events: await hubEvents("o1", by),
      } satisfies GuestAcceptResult;
    },
    rejectGuestRequest: async (id, by) => {
      calls.push(`reject ${id} ${by}`);
      return { id, status: "rejected" };
    },
    pauseGuest: async () => {
      throw new Error("not used");
    },
    sittingCode: async (tableId, by, options) => {
      calls.push(`sitting ${tableId} ${by}${options?.newGuests ? " new" : ""}`);
      return {
        url: "https://kedai.example.my/guest/#AbCdEfGhIjKlMnOpQrStUv",
        tableName: "5",
        partyId: "p1",
      };
    },
  };
}

describe("QR orders on the POS (ADR 0028)", () => {
  it("accepts a request: stores the hub's events and prints the kitchen ticket here", async () => {
    await printers(["kitchen"]);
    const api = fakeApi();
    const order = await acceptGuestRequest(ctx, printing, api, request("r1"), staffId);
    expect(api.calls).toEqual([`accept r1 ${staffId}`]);
    expect(order).toMatchObject({ id: "o1", tableNumber: "5", status: "open" });
    expect(order.lines[0]?.sentToKitchen).toBeTruthy();
    await settle();
    expect(transport.jobs).toHaveLength(1);
    expect(transport.jobs[0]?.text).toContain("Table 5");
    expect(transport.jobs[0]?.text).toContain("2 x Nasi Lemak");
    expect(transport.jobs[0]?.text).toContain("Kurang pedas");
    expect(transport.jobs[0]?.text).toContain("Aminah");

    await rejectGuestRequest(api, request("r2"), staffId);
    expect(api.calls.at(-1)).toBe(`reject r2 ${staffId}`);
  });

  it("prints automatically accepted orders once, on the device chosen for it", async () => {
    await printers(["kitchen"]);
    for (const event of await hubEvents("o1", "qr-ordering")) await ctx.events.append([event]);
    const status: GuestStatus = {
      available: true,
      enabled: true,
      paused: false,
      autoAccept: true,
      codes: "table",
      waiting: [],
      autoAccepted: [request("old", "o1")],
    };
    // Off by default.
    expect(await guestPrintsHere(ctx)).toBe(false);
    expect(await printAutoAccepted(ctx, printing, status)).toBe(0);
    // Switched on, what was already accepted isn't printed again.
    await setGuestPrintsHere(ctx, true, status);
    expect(await printAutoAccepted(ctx, printing, status)).toBe(0);
    for (const event of await hubEvents("o2", "qr-ordering")) await ctx.events.append([event]);
    const next = {
      ...status,
      autoAccepted: [request("old", "o1"), request("new", "o2"), request("later", "o3")],
    };
    // o3 hasn't reached this device yet: it waits.
    expect(await printAutoAccepted(ctx, printing, next)).toBe(1);
    expect(await printAutoAccepted(ctx, printing, next)).toBe(0);
    await settle();
    expect(transport.jobs).toHaveLength(1);
    expect(transport.jobs[0]?.text).toContain("Table 5");
  });

  it("waits for the lines of a request added to an order this device already has", async () => {
    await printers(["kitchen"]);
    const [opened, added, sent] = await hubEvents("o1", "qr-ordering");
    if (!opened || !added || !sent) throw new Error("no events");
    for (const event of [opened, added, sent]) await ctx.events.append([event]);
    await setGuestPrintsHere(ctx, true);
    // The guests order again: the hub adds a line to their table's open order.
    const more = { ...request("more", "o1"), lineIds: ["o1-l2"] };
    const status: GuestStatus = {
      available: true,
      enabled: true,
      paused: false,
      autoAccept: true,
      codes: "table",
      waiting: [],
      autoAccepted: [more],
    };
    // Its notice comes before its events: the order is here, its new line isn't yet.
    expect(await printAutoAccepted(ctx, printing, status)).toBe(0);
    const again = (id: string, type: string, payload: object) =>
      ({ ...added, id, type, deviceSeq: added.deviceSeq + 10, payload }) as Event;
    await ctx.events.append([
      again("e-l2", "order.item_added", { ...added.payload, lineId: "o1-l2", quantity: 1 }),
    ]);
    await ctx.events.append([again("e-sent2", "order.sent_to_kitchen", { lineIds: ["o1-l2"] })]);
    expect(await printAutoAccepted(ctx, printing, status)).toBe(1);
    await settle();
    expect(transport.jobs).toHaveLength(1);
    expect(transport.jobs[0]?.text).toContain("1 x Nasi Lemak");
  });

  it("prints a sitting's QR slip on the receipt printer, or none without one", async () => {
    const api = fakeApi();
    const none = await printTableCode(ctx, printing, api, "t5", staffId);
    expect(none.printed).toBe(0);
    expect(none.code.tableName).toBe("5");
    await printers(["receipt"]);
    const slip = await printTableCode(ctx, printing, api, "t5", staffId);
    expect(slip.printed).toBe(1);
    await settle();
    expect(transport.jobs[0]?.text).toContain("Scan to order");
    expect(transport.jobs[0]?.text).toContain("[IMAGE");
    expect(api.calls).toEqual([`sitting t5 ${staffId}`, `sitting t5 ${staffId}`]);
  });

  it("asks about new guests only at a table with an order still open, and tells the hub", async () => {
    const area = await saveArea(ctx.db, scopeOf(ctx), { name: "Indoor" });
    const table = await saveTable(ctx.db, scopeOf(ctx), { areaId: area, name: "6" });
    expect(await tableTaken(ctx, table)).toEqual([]);

    const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
    const product = catalog.products.find((candidate) => candidate.name === "Nasi Lemak");
    if (!product) throw new Error("no product");
    const seat = async (quantity: number) => {
      const opened = await openOrder(ctx, staffId, {
        channel: "dine_in",
        tableId: table,
        tableNumber: "6",
      });
      await addItem(ctx, staffId, opened.id, { product, modifiers: [], quantity });
      return getOrder(ctx, opened.id);
    };
    const first = await seat(2);
    const [only] = await tableTaken(ctx, table);
    expect(only).toEqual({ total: orderBill(first).total, since: first.opened.at });

    // Two groups at the table (new guests were seated): each order on its own, oldest first,
    // not one total with the older group's time.
    const second = await seat(1);
    expect(await tableTaken(ctx, table)).toEqual([
      { total: orderBill(first).total, since: first.opened.at },
      { total: orderBill(second).total, since: second.opened.at },
    ]);

    const api = fakeApi();
    await printTableCode(ctx, printing, api, table, staffId, { newGuests: true });
    expect(api.calls).toEqual([`sitting ${table} ${staffId} new`]);
  });
});
