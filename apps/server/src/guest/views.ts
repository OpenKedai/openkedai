import { billableLines, type Order, orderBill, orderLineAmount, sum } from "@openkedai/core";
import type { GuestRequest } from "@openkedai/db";
import type { GuestRequestView, GuestTable, StaffGuestRequest } from "@openkedai/sync";

/** A request as its party sees it: what was asked and what became of it, nothing about staff. */
export function requestView(request: GuestRequest): GuestRequestView {
  return {
    id: request.id,
    status: request.status,
    lines: request.lines,
    total: request.total,
    createdAt: request.createdAt,
  };
}

export function staffRequestView(
  request: GuestRequest,
  tableNames: ReadonlyMap<string, string>,
): StaffGuestRequest {
  return {
    ...requestView(request),
    tableId: request.tableId,
    tableName: tableNames.get(request.tableId) ?? "?",
    partyId: request.partyId,
    auto: request.auto,
    orderId: request.orderId,
    lineIds: request.lineIds,
  };
}

/** A party's running bill (ADR 0028): its items and what they add up to. No payments or staff. */
export function billView(orders: readonly Order[]): NonNullable<GuestTable["bill"]> {
  const shown = orders.filter((order) => order.status !== "cancelled");
  return {
    lines: shown.flatMap((order) =>
      billableLines(order).map((line) => ({
        name: line.name,
        quantity: line.quantity,
        ...(line.unit && { unit: line.unit }),
        modifiers: line.modifiers.map((modifier) => modifier.name),
        amount: orderLineAmount(line),
      })),
    ),
    total: sum(shown.map((order) => orderBill(order).total)),
  };
}
