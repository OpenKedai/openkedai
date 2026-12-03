import type { Order, OrderLine } from "./types";

/** Whether a line counts towards the bill: not voided, and not moved to another order. */
export function isBillable(line: OrderLine): boolean {
  return !line.voided && !line.moved;
}

/** The order's lines that count towards its bill, in order. */
export function billableLines(order: Order): OrderLine[] {
  return order.lines.filter(isBillable);
}
