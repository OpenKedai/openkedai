import {
  type Order,
  orderParts,
  parseReceiptQuery,
  type ReceiptCode,
  receiptNumberEnding,
} from "@openkedai/core";
import { getLocalSetting, setLocalSetting } from "@openkedai/db";
import { isoWithOffset } from "@openkedai/events";
import { currentDevice, type PosContext } from "./context";
import { getOrder } from "./orders";

/**
 * Finding a sale from its receipt (ADR 0042): a scanned receipt code, or the Paid tab's search.
 * This device's events only, never the hub: reprinting is printing an order.
 */

export type ReceiptFound = { order: Order; partId?: string };

export type ReceiptScan =
  | { kind: "found"; found: ReceiptFound }
  /** `deviceCode` is `T<n>` from the code; `elsewhere` when that isn't this device. */
  | { kind: "missing"; code: ReceiptCode; deviceCode: string; elsewhere: boolean };

/** How far back the Paid tab's search looks, in days. */
export const RECEIPT_SEARCH_DAYS = 90;

/** The local setting behind Settings → Printers → "Barcode on receipts" (absent = on). */
export const RECEIPT_BARCODE = "print.receipt_barcode";

/**
 * A receipt code scanned at the till: this device's events only, never the hub. `elsewhere`
 * when another device took the number (sync may not have brought it yet).
 */
export async function findReceiptByCode(ctx: PosContext, code: ReceiptCode): Promise<ReceiptScan> {
  const ending = receiptNumberEnding(code);
  const ids = await ctx.events.receiptOrderIds({
    ending,
    fromDate: code.date,
    toDate: code.date,
    limit: SEARCH_LIMIT,
  });
  for (const id of ids) {
    const matches = matching(await getOrder(ctx, id), ending, code.part, code.date);
    if (matches[0]) return { kind: "found", found: matches[0] };
  }
  const deviceCode = `T${code.deviceNumber}`;
  const device = await currentDevice(ctx);
  return { kind: "missing", code, deviceCode, elsewhere: device.code !== deviceCode };
}

/** The Paid tab's search: matches in the last `days` (90), newest first, at most 50. */
export async function searchReceipts(
  ctx: PosContext,
  text: string,
  days: number = RECEIPT_SEARCH_DAYS,
): Promise<ReceiptFound[]> {
  const query = parseReceiptQuery(text);
  if (!query) return [];
  if ("code" in query) {
    const scan = await findReceiptByCode(ctx, query.code);
    return scan.kind === "found" ? [scan.found] : [];
  }
  const today = isoWithOffset(ctx.now()).slice(0, 10);
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - days);
  const ids = await ctx.events.receiptOrderIds({
    ending: query.ending,
    fromDate: from.toISOString().slice(0, 10),
    toDate: today,
    limit: SEARCH_LIMIT,
  });
  const found: ReceiptFound[] = [];
  for (const id of ids) {
    found.push(...matching(await getOrder(ctx, id), query.ending, query.part, null));
  }
  return found.slice(0, SEARCH_LIMIT);
}

/** Most matches a search lists. */
const SEARCH_LIMIT = 50;

/**
 * What of `order` carries a receipt number ending with `ending`: its closed parts (only part
 * `part` when given) on a split bill, else the order itself. With `date`, closed on that local
 * date (a code names the day its receipt was issued).
 */
function matching(
  order: Order,
  ending: string,
  part: number | null,
  date: string | null,
): ReceiptFound[] {
  const fits = (closed: { receiptNumber: string; at: string } | undefined) =>
    closed?.receiptNumber.endsWith(ending) === true &&
    (date === null || closed?.at.slice(0, 10) === date);
  const parts = orderParts(order);
  if (parts.length > 0) {
    return parts
      .filter((entry) => (part === null || entry.number === part) && fits(entry.closed))
      .map((entry) => ({ order, partId: entry.partId }));
  }
  return part === null && fits(order.closed) ? [{ order }] : [];
}

/** Whether receipts printed on this device carry their code. On by default. */
export async function receiptBarcodeOn(ctx: PosContext): Promise<boolean> {
  return (await getLocalSetting(ctx.db, RECEIPT_BARCODE)) !== "false";
}

export async function setReceiptBarcode(ctx: PosContext, on: boolean): Promise<void> {
  await setLocalSetting(ctx.db, RECEIPT_BARCODE, on ? "true" : "false");
}

/**
 * How a receipt code names its sale when the sale isn't found: the till and the day's count as a
 * receipt number ends (`T2-0042`, `T2-0042/2` for a part). The outlet code isn't in the code.
 */
export function receiptCodeLabel(code: ReceiptCode): string {
  const part = code.part === null ? "" : `/${code.part}`;
  return `T${code.deviceNumber}-${String(code.count).padStart(4, "0")}${part}`;
}
