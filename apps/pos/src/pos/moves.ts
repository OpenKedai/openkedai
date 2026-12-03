import { billableLines, type Event, type MovedLine, type Order, sellerOf } from "@openkedai/core";
import { newId } from "@openkedai/db";
import type { PosContext } from "./context";
import { getOrder, openOrder, record } from "./orders";

/** A move that can't happen as asked; `reason` says why (in English, for logs). */
export class MoveError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "MoveError";
  }
}

export type MoveRequest = { lineId: string; quantity: number };

/**
 * Moves units of lines from one open order to another (ADR 0025): two events, written
 * together, one on each order. The lines keep their price, tax, discount, seat, seller and
 * whether the kitchen has them; on the other order they get new line ids.
 */
export async function moveItems(
  ctx: PosContext,
  staffId: string,
  fromOrderId: string,
  toOrderId: string,
  requests: readonly MoveRequest[],
): Promise<{ from: Order; to: Order }> {
  if (fromOrderId === toOrderId) throw new MoveError("Choose another order");
  const [from, to] = await Promise.all([getOrder(ctx, fromOrderId), getOrder(ctx, toOrderId)]);
  if (from.status !== "open" || to.status !== "open")
    throw new MoveError("Both orders must be open");
  if (from.payments.length > 0) throw new MoveError("The order has payments");
  if (to.split && to.payments.length > 0) throw new MoveError("Part of the other bill is paid");
  const moving = requests.filter((request) => request.quantity > 0);
  if (moving.length === 0) throw new MoveError("Nothing to move");

  const lines = moving.map((request): MovedLine => {
    const line = billableLines(from).find((candidate) => candidate.lineId === request.lineId);
    if (!line || request.quantity > line.quantity) {
      throw new MoveError(`Line ${request.lineId} doesn't have ${request.quantity} to move`);
    }
    // A line sold by weight or length moves whole (ADR 0039): nobody moves part of a fish.
    if (line.unit && request.quantity !== line.quantity) {
      throw new MoveError(`Line ${request.lineId} is weighed and moves whole`);
    }
    // A fixed-amount discount stays on what's left of a line; a percentage goes with it.
    const whole = request.quantity === line.quantity;
    const discount =
      line.discount && (whole || line.discount.type === "percent") ? line.discount : undefined;
    return {
      lineId: newId(),
      productId: line.productId,
      name: line.name,
      unitPrice: line.unitPrice,
      quantity: request.quantity,
      modifiers: line.modifiers,
      tax: line.tax,
      serviceCharge: line.serviceCharge,
      // Sold by weight or length (ADR 0039): the unit is money, the other two go with it.
      ...(line.unit !== undefined && { unit: line.unit }),
      ...(line.tare !== undefined && { tare: line.tare }),
      ...(line.scaleLabel !== undefined && { scaleLabel: line.scaleLabel }),
      ...(line.note !== undefined && { note: line.note }),
      ...(line.seat !== undefined && { seat: line.seat }),
      ...(discount && { discount }),
      ...(line.sentToKitchen && { sentToKitchen: true }),
      // The sale stays with whoever sold it, not whoever moved it (ADR 0034).
      ...(sellerOf(line) !== staffId && { soldBy: sellerOf(line) }),
      fromLineId: line.lineId,
    };
  });
  const moveId = newId();
  const out = ctx.createEvent(
    "order.items_moved_out",
    { moveId, toOrderId, lines: moving.map(({ lineId, quantity }) => ({ lineId, quantity })) },
    { staffId, orderId: fromOrderId },
  );
  const into = ctx.createEvent(
    "order.items_moved_in",
    { moveId, fromOrderId, lines },
    { staffId, orderId: toOrderId },
  );
  await ctx.events.append([out, into] as Event[]);
  return {
    from: await getOrder(ctx, fromOrderId),
    to: await getOrder(ctx, toOrderId),
  };
}

/** Moves units of lines to a new order, on a table or none. */
export async function moveItemsToNewOrder(
  ctx: PosContext,
  staffId: string,
  fromOrderId: string,
  requests: readonly MoveRequest[],
  table?: { tableId?: string; tableNumber?: string },
): Promise<{ from: Order; to: Order }> {
  const from = await getOrder(ctx, fromOrderId);
  const opened = await openOrder(ctx, staffId, { channel: from.channel, ...table });
  return moveItems(ctx, staffId, fromOrderId, opened.id, requests);
}

/** Moves every item of `fromOrderId` onto `intoOrderId` and cancels the emptied order. */
export async function mergeOrders(
  ctx: PosContext,
  staffId: string,
  intoOrderId: string,
  fromOrderId: string,
): Promise<Order> {
  const from = await getOrder(ctx, fromOrderId);
  const lines = billableLines(from).map((line) => ({
    lineId: line.lineId,
    quantity: line.quantity,
  }));
  if (lines.length > 0) await moveItems(ctx, staffId, fromOrderId, intoOrderId, lines);
  await record(ctx, staffId, fromOrderId, "order.cancelled", {
    reason: "merged",
    mergedInto: intoOrderId,
  });
  return getOrder(ctx, intoOrderId);
}

/** Ends an open order with no items left and nothing paid (opened by mistake). */
export async function cancelOrder(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  reason: string,
): Promise<Order> {
  const order = await getOrder(ctx, orderId);
  if (billableLines(order).length > 0 || order.payments.length > 0) {
    throw new MoveError("Only an empty order can be cancelled");
  }
  return record(ctx, staffId, orderId, "order.cancelled", { reason });
}

/** Moves an order to another table, or off its table. */
export async function moveToTable(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  table: { tableId: string; tableNumber: string } | null,
): Promise<Order> {
  return record(ctx, staffId, orderId, "order.table_set", table ?? {});
}
