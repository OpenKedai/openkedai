import { type Money, sum } from "../money";
import { type Order, orderBill } from "../order";

/**
 * A table's status on the floor plan (ADR 0025): free; ordering (an order is open); bill
 * printed (every open order's bill was printed); paid (its last order was paid and the
 * table isn't marked free yet).
 */
export type TableStatus = "free" | "ordering" | "billPrinted" | "paid";

/** What a floor plan needs to know about a table. */
export type FloorTable = { id: string; name: string };

export type TableState<T extends FloorTable = FloorTable> = {
  table: T;
  status: TableStatus;
  /** Open orders on the table, oldest first. */
  orders: Order[];
  /** The paid order whose table isn't marked free yet, if any. */
  paid: Order[];
  /** When the guests sat down (the first open order), or when they paid. */
  since?: string;
  /** What the open orders add up to. */
  total: Money;
};

/** Whether an order is on a table: by id, or by name for an order opened with a typed table. */
export function isOnTable(order: Order, table: FloorTable): boolean {
  if (order.tableId) return order.tableId === table.id;
  const name = order.tableNumber?.trim().toLowerCase();
  return name !== undefined && name === table.name.trim().toLowerCase();
}

/**
 * Each table's status from the open orders and the recently closed ones (most recently
 * closed first). Only a table's latest paid order counts: once it is freed, older ones don't
 * hold the table.
 */
export function tableStates<T extends FloorTable>(
  tables: readonly T[],
  open: readonly Order[],
  closed: readonly Order[],
): TableState<T>[] {
  return tables.map((table): TableState<T> => {
    const orders = open.filter((order) => isOnTable(order, table));
    if (orders.length > 0) {
      const printed = orders.every((order) => order.billPrinted);
      return {
        table,
        status: printed ? "billPrinted" : "ordering",
        orders,
        paid: [],
        since: orders.map((order) => order.opened.at).sort()[0],
        total: sum(orders.map((order) => orderBill(order).total)),
      };
    }
    const latest = closed.find((order) => isOnTable(order, table));
    if (!latest?.closed || latest.tableReleased) {
      return { table, status: "free", orders: [], paid: [], total: sum([]) };
    }
    return {
      table,
      status: "paid",
      orders: [],
      paid: [latest],
      since: latest.closed.at,
      total: orderBill(latest).total,
    };
  });
}
