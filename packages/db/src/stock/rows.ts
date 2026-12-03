import type { StockRow } from "@openkedai/core";
import type { stockHistory } from "../schema";

export type HistoryRow = typeof stockHistory.$inferSelect;

/** A `stock_history` row as core's `StockRow`: empty columns are left out. */
export function fromHistoryRow(row: HistoryRow): StockRow {
  const optional = {
    expected: row.expected,
    reason: row.reason,
    note: row.note,
    reference: row.reference,
    supplier: row.supplier,
    deviceId: row.deviceId,
    eventId: row.eventId,
    orderId: row.orderId,
  };
  const result: StockRow = {
    id: row.id,
    tenantId: row.tenantId,
    outletId: row.outletId,
    productId: row.productId,
    kind: row.kind,
    delta: row.delta,
    quantity: row.quantity,
    staffId: row.staffId,
    occurredAt: row.occurredAt,
  };
  for (const [key, value] of Object.entries(optional)) {
    if (value !== null) Object.assign(result, { [key]: value });
  }
  return result;
}

export function toHistoryRow(row: StockRow): HistoryRow {
  return {
    id: row.id,
    tenantId: row.tenantId,
    outletId: row.outletId,
    productId: row.productId,
    kind: row.kind,
    delta: row.delta,
    quantity: row.quantity,
    expected: row.expected ?? null,
    reason: row.reason ?? null,
    note: row.note ?? null,
    reference: row.reference ?? null,
    supplier: row.supplier ?? null,
    staffId: row.staffId,
    deviceId: row.deviceId ?? null,
    eventId: row.eventId ?? null,
    orderId: row.orderId ?? null,
    occurredAt: row.occurredAt,
  };
}

/** Splits values into lists of at most `size`. */
export function chunks<T>(values: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < values.length; start += size) {
    result.push(values.slice(start, start + size));
  }
  return result;
}
