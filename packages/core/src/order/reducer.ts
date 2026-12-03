import {
  type Event,
  type EventPayloads,
  isKnownEventType,
  type OrderEvent,
  type OrderEventType,
} from "../events";
import { MAX_MEASURED_QUANTITY } from "../quantity";
import { measureOf, OVER_CAP, overCap } from "./measure";
import { KITCHEN_EVENTS, kitchenHandlers } from "./reducer-kitchen";
import { type Handler, tableHandlers } from "./reducer-tables";
import type { Order, OrderLine, Stamp } from "./types";

/**
 * Applies one event to an order and returns the new order. Pure: the input is
 * never changed, and the same events in the same order always give the same
 * result. Applying an event twice changes nothing.
 *
 * Events are facts that may arrive from several devices, so an event that cannot
 * apply (a closed order, a missing line, a void without a reason) is recorded in
 * `conflicts` instead of throwing.
 */
export function applyEvent(order: Order | null, event: OrderEvent): Order | null {
  // A type from a newer release (ADR 0030): kept in the log, but this release can't apply it.
  if (!isKnownEventType(event.type)) return order;
  if (!order) return event.type === "order.opened" ? openOrder(event) : null;
  if (order.eventIds.includes(event.id)) return order;

  const applied = { ...order, eventIds: [...order.eventIds, event.id] };
  const stamp = { at: event.occurredAt, by: event.staffId };
  const result =
    statusConflict(order, event) ?? splitGuard(order, event) ?? handle(applied, event, stamp);
  if (typeof result === "string") {
    return { ...applied, conflicts: [...order.conflicts, { eventId: event.id, reason: result }] };
  }
  if (!changesBill(event)) return result;
  // A change to the bill of a split order nobody has paid yet undoes the split, and a printed
  // bill no longer matches, so the table shows ordering again (ADR 0025).
  const { split: _split, billPrinted: _printed, ...changed } = result;
  return changed;
}

/** Events a closed order still accepts: refunds, and freeing its table. */
const AFTER_CLOSE: readonly OrderEventType[] = ["order.refunded", "order.table_released"];

function statusConflict(order: Order, event: OrderEvent): string | undefined {
  // The kitchen bumps food whether the order is open, paid or merged away.
  if (KITCHEN_EVENTS.includes(event.type)) return undefined;
  if (order.status === "cancelled") return "The order is cancelled";
  const afterClose = AFTER_CLOSE.includes(event.type);
  if (order.status === "closed" && !afterClose) return "The order is closed";
  if (order.status === "open" && afterClose) {
    return event.type === "order.refunded"
      ? "Only a closed order can be refunded"
      : "Only a paid order's table can be freed";
  }
  return undefined;
}

/** Whether an event changes what the bill adds up to. */
function changesBill(event: OrderEvent): boolean {
  switch (event.type) {
    case "order.item_added":
    case "order.item_voided":
    case "order.discount_applied":
    case "order.service_charge_set":
    case "order.items_moved_out":
    case "order.items_moved_in":
      return true;
    case "order.item_changed":
      return event.payload.quantity !== undefined || event.payload.modifiers !== undefined;
    default:
      return false;
  }
}

/** Once part of a split bill is paid, the bill can't change: the paid parts' receipts stand. */
function splitGuard(order: Order, event: OrderEvent): string | undefined {
  if (order.split && order.payments.length > 0 && changesBill(event)) {
    return "Part of this bill is paid, so it can't change";
  }
  return undefined;
}

function handle(order: Order, event: OrderEvent, stamp: Stamp): Order | string {
  const handler = allHandlers[event.type] as Handler<typeof event.type>;
  return handler(order, event.payload, stamp);
}

function openOrder(event: Event<"order.opened"> & { orderId: string }): Order {
  const { payload } = event;
  return {
    id: event.orderId,
    tenantId: event.tenantId,
    outletId: event.outletId,
    status: "open",
    channel: payload.channel,
    ...(payload.tableNumber !== undefined && { tableNumber: payload.tableNumber }),
    ...(payload.tableId !== undefined && { tableId: payload.tableId }),
    pricing: payload.pricing,
    serviceChargeBasisPoints: payload.serviceChargeBasisPoints,
    serviceChargeBase: payload.serviceChargeBase,
    opened: { at: event.occurredAt, by: event.staffId, deviceId: event.deviceId },
    lines: [],
    payments: [],
    refunds: [],
    conflicts: [],
    eventIds: [event.id],
  };
}

type CoreEventType = Exclude<
  OrderEventType,
  keyof typeof tableHandlers | keyof typeof kitchenHandlers
>;

const handlers: { [T in CoreEventType]: Handler<T> } = {
  "order.opened": () => "The order is already open",

  "order.item_added": (order, item, stamp) => {
    if (findLine(order, item.lineId)) return `Line ${item.lineId} already exists`;
    if (overCap(item)) return OVER_CAP;
    const line: OrderLine = {
      lineId: item.lineId,
      productId: item.productId,
      name: item.name,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      modifiers: item.modifiers,
      tax: item.tax,
      serviceCharge: item.serviceCharge,
      ...(item.note !== undefined && { note: item.note }),
      ...(item.seat !== undefined && item.seat > 0 && { seat: item.seat }),
      ...(item.soldBy !== undefined && { soldBy: item.soldBy }),
      ...(item.priceEntered && { priceEntered: true as const }),
      ...measureOf(item),
      added: stamp,
    };
    return { ...order, lines: [...order.lines, line] };
  },

  "order.item_changed": (order, change) =>
    change.quantity !== undefined &&
    change.quantity > MAX_MEASURED_QUANTITY &&
    findLine(order, change.lineId)?.unit !== undefined
      ? OVER_CAP
      : updateLine(order, change.lineId, ({ seat, ...line }) => ({
          ...line,
          ...(change.quantity !== undefined && { quantity: change.quantity }),
          ...(change.modifiers !== undefined && { modifiers: change.modifiers }),
          ...(change.note !== undefined && { note: change.note }),
          ...(change.soldBy !== undefined && { soldBy: change.soldBy }),
          ...(change.seat === undefined
            ? seat !== undefined && { seat }
            : change.seat > 0 && { seat: change.seat }),
        })),

  "order.item_voided": (order, { lineId, reason }, stamp) => {
    if (reason.trim() === "") return "A void needs a reason";
    const line = findLine(order, lineId);
    if (line?.voided) return `Line ${lineId} is already voided`;
    return updateLine(order, lineId, (current) => ({ ...current, voided: { ...stamp, reason } }));
  },

  "order.discount_applied": (order, { target, discount }) => {
    if (target.kind === "bill") {
      const { billDiscount: _, ...rest } = order;
      return discount ? { ...rest, billDiscount: discount } : rest;
    }
    return updateLine(order, target.lineId, ({ discount: _, ...line }) =>
      discount ? { ...line, discount } : line,
    );
  },

  "order.service_charge_set": (order, { basisPoints, base }) => ({
    ...order,
    serviceChargeBasisPoints: basisPoints,
    serviceChargeBase: base ?? order.serviceChargeBase,
  }),

  "order.sent_to_kitchen": (order, { lineIds }, stamp) => {
    const missing = lineIds.find((lineId) => !findLine(order, lineId));
    if (missing) return `Line ${missing} does not exist`;
    return {
      ...order,
      lines: order.lines.map((line) =>
        lineIds.includes(line.lineId) ? { ...line, sentToKitchen: stamp } : line,
      ),
    };
  },

  "order.fields_set": (order, { fields }) => {
    // A Map keeps each field where it was first set, so the receipt order is stable.
    const byId = new Map((order.fields ?? []).map((field) => [field.fieldId, field]));
    for (const field of fields) {
      if (field.value === "") byId.delete(field.fieldId);
      else byId.set(field.fieldId, field);
    }
    const { fields: _, ...rest } = order;
    return byId.size > 0 ? { ...rest, fields: [...byId.values()] } : rest;
  },

  "order.payment_recorded": (order, payment, stamp) => {
    if (order.payments.some((existing) => existing.paymentId === payment.paymentId)) {
      return `Payment ${payment.paymentId} is already recorded`;
    }
    const partProblem = paymentPartProblem(order, payment.partId);
    if (partProblem) return partProblem;
    return { ...order, payments: [...order.payments, { ...payment, ...stamp }] };
  },

  "order.closed": (order, { receiptNumber, shiftId }, stamp) => {
    const open = order.split?.parts.some((part) => !order.split?.closed[part.partId]);
    if (open) return "Parts of the bill are still to pay";
    return {
      ...order,
      status: "closed",
      closed: { ...stamp, receiptNumber, ...(shiftId !== undefined && { shiftId }) },
    };
  },

  "order.refunded": (order, refund, stamp) => {
    const problem = refundProblem(order, refund);
    return problem ?? { ...order, refunds: [...order.refunds, { ...refund, ...stamp }] };
  },
};

const allHandlers: { [T in OrderEventType]: Handler<T> } = {
  ...handlers,
  ...tableHandlers,
  ...kitchenHandlers,
};

/** A split order's payments name an open part; other orders' payments name none. */
function paymentPartProblem(order: Order, partId: string | undefined): string | undefined {
  if (!order.split) return partId === undefined ? undefined : "The order isn't split";
  if (partId === undefined) return "A payment on a split bill must say which part it pays";
  if (!order.split.parts.some((part) => part.partId === partId)) return `No part ${partId}`;
  if (order.split.closed[partId]) return `Part ${partId} is already paid`;
  return undefined;
}

/** A refund by line can't give back more units of a line than were sold. */
function refundProblem(order: Order, refund: EventPayloads["order.refunded"]): string | undefined {
  const refunded = new Map<string, number>();
  for (const earlier of [...order.refunds, refund]) {
    for (const { lineId, quantity } of earlier.lines ?? []) {
      refunded.set(lineId, (refunded.get(lineId) ?? 0) + quantity);
    }
  }
  const lineIds = new Set((refund.lines ?? []).map((line) => line.lineId));
  for (const [lineId, count] of refunded) {
    if (!lineIds.has(lineId)) continue;
    const line = findLine(order, lineId);
    if (!line || line.voided || line.moved) return `Line ${lineId} wasn't sold on this order`;
    if (count > line.quantity) {
      return `Line ${lineId} can't be refunded more than ${line.quantity} times`;
    }
  }
  return undefined;
}

function findLine(order: Order, lineId: string): OrderLine | undefined {
  return order.lines.find((line) => line.lineId === lineId);
}

/** Replaces one line, unless it is missing, voided or moved away. */
function updateLine(
  order: Order,
  lineId: string,
  update: (line: OrderLine) => OrderLine,
): Order | string {
  const line = findLine(order, lineId);
  if (!line) return `Line ${lineId} does not exist`;
  if (line.voided) return `Line ${lineId} is voided`;
  if (line.moved) return `Line ${lineId} moved to another order`;
  return {
    ...order,
    lines: order.lines.map((current) => (current === line ? update(current) : current)),
  };
}
