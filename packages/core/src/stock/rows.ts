/**
 * Stock movements as rows (ADR 0040): every change to on hand is a signed difference, so the
 * same events give the same rows and levels on every device and the hub, whatever order they
 * arrive in.
 */
import type { StockEvent } from "../events";
import { isBillable } from "../order/lines";
import { isCustomLine, type Order, type OrderLine, type OrderRefund } from "../order/types";
import { STOCK_SCALE } from "./quantity";

export type StockRowKind = "received" | "adjusted" | "counted" | "sale" | "refund" | "written_off";

export type StockRow = {
  /**
   * Made from what it records: `<eventId>:<productId>` for stock events,
   * `<orderId>:<lineId>:sale` for sales, `<orderId>:<refundId>:<lineId>` for refunds.
   */
  id: string;
  tenantId: string;
  outletId: string;
  productId: string;
  kind: StockRowKind;
  /** Signed change to on hand (0 for written_off). */
  delta: number;
  /** The amount moved; for a count, what was counted. */
  quantity: number;
  /** A count's expected level. */
  expected?: number;
  /** An adjustment's reason code, or a count's source. */
  reason?: string;
  note?: string;
  /** Receipt number for sales and refunds; the supplier's reference for receipts. */
  reference?: string;
  /** Who delivered goods received. */
  supplier?: string;
  staffId: string;
  deviceId?: string;
  eventId?: string;
  orderId?: string;
  occurredAt: string;
};

/** Rows for a stock event: one per product (a repeated product counts once, the first line). */
export function stockEventRows(event: StockEvent): StockRow[] {
  const base = {
    tenantId: event.tenantId,
    outletId: event.outletId,
    staffId: event.staffId,
    deviceId: event.deviceId,
    eventId: event.id,
    occurredAt: event.occurredAt,
  };
  const note = event.payload.note !== undefined ? { note: event.payload.note } : {};
  const rows = ((): StockRow[] => {
    switch (event.type) {
      case "stock.received": {
        const { reference, supplier } = event.payload;
        return event.payload.lines.map((line) => ({
          id: `${event.id}:${line.productId}`,
          ...base,
          productId: line.productId,
          kind: "received",
          delta: line.quantity,
          quantity: line.quantity,
          ...note,
          ...(reference !== undefined && { reference }),
          ...(supplier !== undefined && { supplier }),
        }));
      }
      case "stock.adjusted":
        return event.payload.lines.map((line) => ({
          id: `${event.id}:${line.productId}`,
          ...base,
          productId: line.productId,
          kind: "adjusted",
          delta: line.delta,
          quantity: Math.abs(line.delta),
          reason: event.payload.reason,
          ...note,
        }));
      case "stock.counted":
        return event.payload.lines.map((line) => ({
          id: `${event.id}:${line.productId}`,
          ...base,
          productId: line.productId,
          kind: "counted",
          delta: line.counted - line.expected,
          quantity: line.counted,
          expected: line.expected,
          reason: event.payload.source,
          ...note,
        }));
    }
  })();
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(row.id) && seen.add(row.id));
}

/**
 * What one sold line takes from stock, in thousandths: a measured line's quantity; a price
 * label's estimated quantity for each unit; otherwise pieces × 1000.
 */
export function stockQuantityOf(line: OrderLine): number {
  if (line.unit) return line.quantity;
  const estimate = line.scaleLabel?.estimatedQuantity;
  return line.quantity * (estimate ?? STOCK_SCALE);
}

/**
 * Rows for an order, from its replayed state: nothing unless it is closed; then one `sale` row
 * per billable line with a product, and per refunded line one `refund` (back on the shelf) or
 * `written_off` row. A refund's amount is the line's stock for all units refunded so far less
 * what earlier refunds took, rounded down, so a line's refunds add up exactly to its sale. The
 * one place a sold line becomes stock movements.
 */
export function orderStockRows(order: Order): StockRow[] {
  const closed = order.closed;
  if (order.status !== "closed" || !closed) return [];
  const lines = order.lines.filter((line) => isBillable(line) && !isCustomLine(line));
  const base = { tenantId: order.tenantId, outletId: order.outletId, orderId: order.id };
  const rows: StockRow[] = lines.map((line) => {
    const quantity = stockQuantityOf(line);
    return {
      id: `${order.id}:${line.lineId}:sale`,
      ...base,
      productId: line.productId,
      kind: "sale",
      delta: -quantity,
      quantity,
      reference: closed.receiptNumber,
      staffId: closed.by,
      deviceId: order.opened.deviceId,
      occurredAt: closed.at,
    };
  });
  const refunded = new Map<string, number>();
  for (const refund of order.refunds) {
    for (const { line, units, restock } of refundedUnits(refund, lines, refunded)) {
      const before = refunded.get(line.lineId) ?? 0;
      const after = before + units;
      refunded.set(line.lineId, after);
      const amount = shareOf(line, after) - shareOf(line, before);
      rows.push({
        id: `${order.id}:${refund.refundId}:${line.lineId}`,
        ...base,
        productId: line.productId,
        kind: restock ? "refund" : "written_off",
        delta: restock ? amount : 0,
        quantity: amount,
        reference: closed.receiptNumber,
        reason: refund.reason,
        staffId: refund.by,
        occurredAt: refund.at,
      });
    }
  }
  return rows;
}

/** The line's stock for `units` of its quantity, rounded down. */
function shareOf(line: OrderLine, units: number): number {
  return Number((BigInt(stockQuantityOf(line)) * BigInt(units)) / BigInt(line.quantity));
}

type Refunded = { line: OrderLine; units: number; restock: boolean };

/**
 * The units a refund gives back of each stocked line. A refund by line says so; one from before
 * ADR 0025 gives back the rest of the lines it names, or of every line.
 */
function refundedUnits(
  refund: OrderRefund,
  lines: readonly OrderLine[],
  refunded: ReadonlyMap<string, number>,
): Refunded[] {
  const byId = new Map(lines.map((line) => [line.lineId, line]));
  if (refund.lines) {
    return refund.lines.flatMap((entry): Refunded[] => {
      const line = byId.get(entry.lineId);
      if (!line) return [];
      const left = line.quantity - (refunded.get(line.lineId) ?? 0);
      const units = Math.min(entry.quantity, left);
      return units > 0 ? [{ line, units, restock: entry.restock !== false }] : [];
    });
  }
  const named = refund.lineIds ? new Set(refund.lineIds) : null;
  return lines.flatMap((line): Refunded[] => {
    if (named && !named.has(line.lineId)) return [];
    const units = line.quantity - (refunded.get(line.lineId) ?? 0);
    return units > 0 ? [{ line, units, restock: true }] : [];
  });
}

/** On hand per `<outletId>\0<productId>`: the sum of the rows' deltas (the tests' reference). */
export function stockLevelsOf(rows: readonly StockRow[]): Map<string, number> {
  const levels = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.outletId}\0${row.productId}`;
    levels.set(key, (levels.get(key) ?? 0) + row.delta);
  }
  return levels;
}

export type StockState = "ok" | "low" | "out";

/** out: at or below 0; low: at or below the low-stock level; otherwise ok. */
export function stockState(onHand: number, lowStock: number | null): StockState {
  if (onHand <= 0) return "out";
  if (lowStock !== null && onHand <= lowStock) return "low";
  return "ok";
}
