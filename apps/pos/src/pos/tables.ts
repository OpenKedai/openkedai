import { type TableState as CoreTableState, tableStates } from "@openkedai/core";
import { type DiningTable, type Floor, loadFloor } from "@openkedai/db";
import { isoWithOffset } from "@openkedai/events";
import { type PosContext, scopeOf } from "./context";
import { getOrder, listOpenOrders, record } from "./orders";

export type { TableStatus } from "@openkedai/core";
export type TableState = CoreTableState<DiningTable>;

/** A paid table goes back to free by itself after this long, if nobody marks it free. */
export const PAID_HOURS = 12;

/** The floor plan with every table's status (ADR 0025), from the orders on this device. */
export async function floorState(ctx: PosContext): Promise<{ floor: Floor; tables: TableState[] }> {
  const since = isoWithOffset(new Date(ctx.now().getTime() - PAID_HOURS * 3_600_000));
  const [floor, open, closedIds] = await Promise.all([
    loadFloor(ctx.db, scopeOf(ctx)),
    listOpenOrders(ctx),
    ctx.events.closedOrderIds(since),
  ]);
  const closed = await Promise.all(closedIds.map((id) => getOrder(ctx, id)));
  return { floor, tables: tableStates(floor.tables, open, closed) };
}

/** Marks a paid table free again. */
export async function freeTable(ctx: PosContext, staffId: string, state: TableState) {
  for (const order of state.paid) {
    await record(ctx, staffId, order.id, "order.table_released", {});
  }
}

/** Minutes since an ISO time, for "seated 25 min". */
export function minutesSince(ctx: PosContext, iso: string): number {
  return Math.max(0, Math.floor((ctx.now().getTime() - Date.parse(iso)) / 60_000));
}
