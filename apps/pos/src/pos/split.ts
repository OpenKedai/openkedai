import {
  billableLines,
  type Money,
  type Order,
  type OrderSplit,
  splitProblem,
  splitUnitsOf,
} from "@openkedai/core";
import { newId } from "@openkedai/db";
import type { PosContext } from "./context";
import { getOrder, record } from "./orders";

/** The split can't apply to the order as it is; `reason` says why (from core, in English). */
export class SplitError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "SplitError";
  }
}

/** Splits the bill (ADR 0025), replacing any split; only while nothing is paid. */
export async function splitBill(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  split: OrderSplit,
): Promise<Order> {
  const order = await getOrder(ctx, orderId);
  if (order.payments.length > 0) throw new SplitError("The bill has payments");
  const problem = splitProblem(order, split);
  if (problem) throw new SplitError(problem);
  return record(ctx, staffId, orderId, "order.split_set", { split });
}

/** Puts the bill back together; only while nothing is paid. */
export async function unsplitBill(ctx: PosContext, staffId: string, orderId: string) {
  const order = await getOrder(ctx, orderId);
  if (!order.split) return order;
  if (order.payments.length > 0) throw new SplitError("The bill has payments");
  return record(ctx, staffId, orderId, "order.split_set", { split: null });
}

export function equalSplit(count: number): OrderSplit {
  return { by: "equal", parts: Array.from({ length: count }, () => ({ partId: newId() })) };
}

/** Parts paying these amounts, and a last part paying the rest. */
export function amountSplit(amounts: readonly Money[]): OrderSplit {
  return {
    by: "amount",
    parts: [...amounts.map((amount) => ({ partId: newId(), amount })), { partId: newId() }],
  };
}

/**
 * Who pays for each line in an items split: a part index for each unit of the line, or
 * `"shared"` to share it equally between all parts. A line sold by weight or length is one
 * unit (ADR 0039): one index, never one per gram.
 */
export type ItemAssignment = ReadonlyMap<string, readonly number[] | "shared">;

/** An items split from an assignment; parts left with nothing are dropped. */
export function itemsSplit(order: Order, assignment: ItemAssignment, count: number): OrderSplit {
  const parts = Array.from({ length: count }, () => ({
    partId: newId(),
    lines: [] as { lineId: string; units: number; of: number }[],
  }));
  for (const line of billableLines(order)) {
    const assigned = assignment.get(line.lineId);
    if (assigned === "shared") {
      for (const part of parts) part.lines.push({ lineId: line.lineId, units: 1, of: count });
      continue;
    }
    const units = new Map<number, number>();
    for (const index of assigned ?? []) units.set(index, (units.get(index) ?? 0) + 1);
    for (const [index, taken] of units) {
      parts[index]?.lines.push({ lineId: line.lineId, units: taken, of: splitUnitsOf(line) });
    }
  }
  return { by: "items", parts: parts.filter((part) => part.lines.length > 0) };
}

/** Every unit of every line on the first part: where an items split starts. */
export function startingAssignment(order: Order): Map<string, number[] | "shared"> {
  return new Map(
    billableLines(order).map((line) => [
      line.lineId,
      Array.from({ length: splitUnitsOf(line) }, () => 0),
    ]),
  );
}

/** The seats items were taken for, in order. */
export function seatsOf(order: Order): number[] {
  const seats = new Set(billableLines(order).flatMap((line) => (line.seat ? [line.seat] : [])));
  return [...seats].sort((a, b) => a - b);
}

/**
 * One part per seat, each with its seat's items; items without a seat are shared by every
 * seat. Null when fewer than two seats have items.
 */
export function seatSplit(order: Order): OrderSplit | null {
  const seats = seatsOf(order);
  if (seats.length < 2) return null;
  const parts = seats.map((seat) => ({
    partId: newId(),
    seat,
    lines: billableLines(order).flatMap((line) => {
      if (line.seat === undefined) return [{ lineId: line.lineId, units: 1, of: seats.length }];
      return line.seat === seat
        ? [{ lineId: line.lineId, units: line.quantity, of: line.quantity }]
        : [];
    }),
  }));
  return { by: "items", parts };
}
