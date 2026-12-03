import {
  cashDue,
  type Order,
  type PaymentMethod,
  type RefundRequest,
  refundLines,
  refundTotal,
  ZERO,
} from "@openkedai/core";
import { newId } from "@openkedai/db";
import { isoWithOffset } from "@openkedai/events";
import type { PosContext } from "./context";
import { cashRoundingIncrement, getOrder, record } from "./orders";
import { shiftForPayment } from "./shifts";

/** Orders closed on this device's database in the last `hours`, most recent first. */
export async function recentReceipts(ctx: PosContext, hours = 24): Promise<Order[]> {
  const since = isoWithOffset(new Date(ctx.now().getTime() - hours * 3_600_000));
  const ids = await ctx.events.closedOrderIds(since);
  return Promise.all(ids.map((id) => getOrder(ctx, id)));
}

export type RefundInput = {
  lines: readonly RefundRequest[];
  method: PaymentMethod;
  reason: string;
  /**
   * Per line id: true back on the shelf, false written off (ADR 0040). The screen asks only for
   * lines whose item tracks stock; lines left out carry no `restock`, read as back on the shelf.
   */
  restock?: ReadonlyMap<string, boolean>;
};

/**
 * Refunds units of a paid order's lines (ADR 0025): what they cost after discounts, with
 * their tax and service charge, worked out in core so refunds add up to the sale. Cash is
 * rounded like a payment. Stamped with the open shift; when shifts are required and none is
 * open, nothing is recorded.
 */
export async function refundOrder(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  input: RefundInput,
): Promise<Order> {
  const order = await getOrder(ctx, orderId);
  if (order.status !== "closed") throw new Error("Only a paid order can be refunded");
  if (!input.reason.trim()) throw new Error("A refund needs a reason");
  const lines = refundLines(order, input.lines).map((line) => {
    const restock = input.restock?.get(line.lineId);
    return restock === undefined ? line : { ...line, restock };
  });
  if (lines.length === 0) throw new Error("Choose what to refund");
  const total = refundTotal(order, lines);
  const cash =
    input.method === "cash"
      ? cashDue(total, { increment: await cashRoundingIncrement(ctx) })
      : { due: total, rounding: ZERO };
  const shift = await shiftForPayment(ctx);
  return record(ctx, staffId, orderId, "order.refunded", {
    refundId: newId(),
    method: input.method,
    amount: cash.due,
    rounding: cash.rounding,
    reason: input.reason.trim(),
    lines,
    ...(shift && { shiftId: shift.id }),
  });
}
