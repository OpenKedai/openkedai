import type { EventPayloads, OrderEventType } from "../events";
import { billableLines, isBillable } from "./lines";
import { measureOf, OVER_CAP, overCap } from "./measure";
import { splitProblem } from "./split-rules";
import type { Order, OrderLine, Stamp } from "./types";

/** A handler returns the next order, or a reason the event cannot be applied. */
export type Handler<T extends OrderEventType> = (
  order: Order,
  payload: EventPayloads[T],
  stamp: Stamp,
) => Order | string;

type TableEventType =
  | "order.split_set"
  | "order.part_closed"
  | "order.items_moved_out"
  | "order.items_moved_in"
  | "order.table_set"
  | "order.bill_printed"
  | "order.cancelled"
  | "order.table_released";

/** Split bills, moving items and tables (ADR 0025). */
export const tableHandlers: { [T in TableEventType]: Handler<T> } = {
  "order.split_set": (order, { split }) => {
    if (order.payments.length > 0) return "The bill has payments, so it can't be split now";
    const { split: _, ...rest } = order;
    if (!split) return rest;
    const problem = splitProblem(order, split);
    return problem ?? { ...rest, split: { ...split, closed: {} } };
  },

  "order.part_closed": (order, { partId, receiptNumber, shiftId }, stamp) => {
    if (!order.split) return "The order isn't split";
    if (!order.split.parts.some((part) => part.partId === partId)) return `No part ${partId}`;
    if (order.split.closed[partId]) return `Part ${partId} is already paid`;
    const closed = { ...stamp, receiptNumber, ...(shiftId !== undefined && { shiftId }) };
    return {
      ...order,
      split: { ...order.split, closed: { ...order.split.closed, [partId]: closed } },
    };
  },

  "order.items_moved_out": (order, { toOrderId, lines }, stamp) => {
    if (order.payments.length > 0) return "Items can't leave an order with payments";
    const moving = new Map<string, number>();
    for (const { lineId, quantity } of lines) {
      moving.set(lineId, (moving.get(lineId) ?? 0) + quantity);
    }
    for (const [lineId, quantity] of moving) {
      const line = order.lines.find((candidate) => candidate.lineId === lineId);
      if (!line || !isBillable(line)) return `Line ${lineId} can't be moved`;
      if (quantity > line.quantity) return `Line ${lineId} has only ${line.quantity}`;
    }
    return {
      ...order,
      lines: order.lines.map((line): OrderLine => {
        const quantity = moving.get(line.lineId);
        if (quantity === undefined) return line;
        if (quantity === line.quantity) return { ...line, moved: { ...stamp, toOrderId } };
        return { ...line, quantity: line.quantity - quantity };
      }),
    };
  },

  "order.items_moved_in": (order, { fromOrderId, lines }, stamp) => {
    const existing = new Set(order.lines.map((line) => line.lineId));
    const added = lines.map((moved): OrderLine | string => {
      if (existing.has(moved.lineId)) return `Line ${moved.lineId} already exists`;
      if (overCap(moved)) return OVER_CAP;
      existing.add(moved.lineId);
      return {
        lineId: moved.lineId,
        productId: moved.productId,
        name: moved.name,
        unitPrice: moved.unitPrice,
        quantity: moved.quantity,
        modifiers: moved.modifiers,
        tax: moved.tax,
        serviceCharge: moved.serviceCharge,
        ...(moved.note !== undefined && { note: moved.note }),
        ...(moved.seat !== undefined && { seat: moved.seat }),
        ...(moved.discount !== undefined && { discount: moved.discount }),
        ...(moved.soldBy !== undefined && { soldBy: moved.soldBy }),
        ...(moved.priceEntered && { priceEntered: true as const }),
        // The unit is money: without it a weighed line would total its thousandths as pieces.
        ...measureOf(moved),
        added: stamp,
        ...(moved.sentToKitchen && { sentToKitchen: stamp }),
        movedFrom: { orderId: fromOrderId, lineId: moved.fromLineId },
      };
    });
    const problem = added.find((line): line is string => typeof line === "string");
    if (problem) return problem;
    return { ...order, lines: [...order.lines, ...(added as OrderLine[])] };
  },

  "order.table_set": (order, { tableId, tableNumber }) => {
    const { tableId: _id, tableNumber: _number, ...rest } = order;
    return {
      ...rest,
      ...(tableNumber !== undefined && { tableNumber }),
      ...(tableId !== undefined && { tableId }),
    };
  },

  "order.bill_printed": (order, _, stamp) => ({ ...order, billPrinted: stamp }),

  "order.cancelled": (order, { reason, mergedInto }, stamp) => {
    if (order.payments.length > 0) return "An order with payments can't be cancelled";
    if (billableLines(order).length > 0) return "Only an order with no items can be cancelled";
    if (reason.trim() === "") return "A cancellation needs a reason";
    return {
      ...order,
      status: "cancelled",
      cancelled: { ...stamp, reason, ...(mergedInto !== undefined && { mergedInto }) },
    };
  },

  "order.table_released": (order, _, stamp) => ({ ...order, tableReleased: stamp }),
};
