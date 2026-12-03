import { type Order, type OrderLine, sellerOf } from "@openkedai/core";
import type { StaffMember } from "@openkedai/db";
import { NotAllowedError } from "./attendance";
import type { PosContext } from "./context";
import { record } from "./orders";

/**
 * Who may change who sold a line (ADR 0034): owners and managers on any line; other staff on
 * lines they added themselves, so a cashier can credit the colleague who served the customer
 * but can't take a colleague's sale.
 */
export function canChangeSoldBy(staff: Pick<StaffMember, "id" | "role">, line: OrderLine): boolean {
  return staff.role !== "cashier" || line.added.by === staff.id;
}

/** Credits a line's sale to another staff member. Changes no total, tax or payment. */
export async function setSoldBy(
  ctx: PosContext,
  staff: Pick<StaffMember, "id" | "role">,
  order: Order,
  lineId: string,
  soldBy: string,
): Promise<Order> {
  const line = order.lines.find((candidate) => candidate.lineId === lineId);
  if (!line) throw new Error(`Line ${lineId} not found`);
  if (!canChangeSoldBy(staff, line)) throw new NotAllowedError("Not your line to change");
  if (sellerOf(line) === soldBy) return order;
  return record(ctx, staff.id, order.id, "order.item_changed", { lineId, soldBy });
}

/** The line sheet's update: quantity and seat, and who sold it (checked like `setSoldBy`). */
export async function changeLine(
  ctx: PosContext,
  staff: Pick<StaffMember, "id" | "role">,
  order: Order,
  lineId: string,
  change: { quantity?: number; seat?: number; soldBy?: string },
): Promise<Order> {
  const { soldBy, ...rest } = change;
  const next = soldBy === undefined ? order : await setSoldBy(ctx, staff, order, lineId, soldBy);
  if (rest.quantity === undefined && rest.seat === undefined) return next;
  return record(ctx, staff.id, order.id, "order.item_changed", { lineId, ...rest });
}
