import {
  cashDue,
  changeFor,
  type Discount,
  type Event,
  type EventPayloads,
  type Money,
  type Order,
  type OrderEvent,
  type OrderEventType,
  type OrderModifier,
  orderBalance,
  orderParts,
  type PaymentMethod,
  type PricingMode,
  replayOrder,
  type SalesChannel,
  sen,
  type TaxSnapshot,
  ZERO,
} from "@openkedai/core";
import {
  type Modifier,
  newId,
  nextReceiptNumber,
  type Outlet,
  openAttempts,
  orderOpenedPayload,
  type Product,
  pricingFor as sharedPricingFor,
  taxSnapshotFor as sharedTaxSnapshotFor,
  toOrderModifiers as sharedToOrderModifiers,
} from "@openkedai/db";
import { isoWithOffset } from "@openkedai/events";
import { assertCanSell } from "./attendance";
import { currentDevice, currentOutlet, type PosContext } from "./context";
import { checkItemPrice } from "./price-entry";
import { shiftForPayment } from "./shifts";
import { measuredLine } from "./weight";

/** Records one event for an order and returns the order's new state. */
export async function record<T extends OrderEventType>(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  type: T,
  payload: EventPayloads[T],
): Promise<Order> {
  const event = ctx.createEvent(type, payload, { staffId, orderId });
  await ctx.events.append([event as Event]);
  // A close or refund moves stock (ADR 0040): caught up in the background, never on the sale's
  // path. A first pass over a long log can take minutes on a cheap tablet; the sale goes on.
  if (type === "order.closed" || type === "order.refunded") ctx.stock.kick();
  return getOrder(ctx, orderId);
}

export async function getOrder(ctx: PosContext, orderId: string): Promise<Order> {
  const order = replayOrder((await ctx.events.forOrder(orderId)) as OrderEvent[]);
  if (!order) throw new Error(`Order ${orderId} not found`);
  return order;
}

/** Orders that are open (held or in progress), oldest first. */
export async function listOpenOrders(ctx: PosContext): Promise<Order[]> {
  const ids = await ctx.events.openOrderIds();
  return Promise.all(ids.map((id) => getOrder(ctx, id)));
}

export function pricingFor(outlet: Outlet, channel: SalesChannel): PricingMode {
  return sharedPricingFor(outlet, channel);
}

export async function openOrder(
  ctx: PosContext,
  staffId: string,
  table: { channel: SalesChannel; tableNumber?: string; tableId?: string },
): Promise<Order> {
  const outlet = await currentOutlet(ctx);
  return record(ctx, staffId, newId(), "order.opened", orderOpenedPayload(outlet, table));
}

/** The tax code an item is sold under: the product's, or the pack's code for unregistered outlets. */
export function taxSnapshotFor(ctx: PosContext, outlet: Outlet, product: Product): TaxSnapshot {
  return sharedTaxSnapshotFor(ctx.pack, outlet, product);
}

export function toOrderModifiers(modifiers: readonly Modifier[]): OrderModifier[] {
  return sharedToOrderModifiers(modifiers);
}

export type ItemChoice = {
  product: Product;
  modifiers: readonly Modifier[];
  /** Pieces, or thousandths of the product's unit when it is sold by weight or length (ADR 0039). */
  quantity: number;
  /** Thousandths taken off a gross reading (weighed in the container); informational. */
  tare?: number;
  note?: string;
  /** The price keyed in for an open-price product (ADR 0038); refused for any other. */
  price?: Money;
};

export async function addItem(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  choice: ItemChoice,
): Promise<Order> {
  await assertCanSell(ctx, staffId);
  await checkItemPrice(ctx, staffId, choice.product, choice.price);
  const measure = measuredLine(choice.product, choice.quantity, choice.modifiers, choice.tare);
  const outlet = await currentOutlet(ctx);
  const entered = choice.product.openPrice ? choice.price : undefined;
  return record(ctx, staffId, orderId, "order.item_added", {
    lineId: newId(),
    productId: choice.product.id,
    name: choice.product.name,
    unitPrice: entered ?? sen(choice.product.price),
    quantity: choice.quantity,
    ...measure,
    tax: taxSnapshotFor(ctx, outlet, choice.product),
    serviceCharge: choice.product.serviceCharge,
    ...(choice.note?.trim() && { note: choice.note.trim() }),
    ...(entered !== undefined && { priceEntered: true as const }),
  });
}

/**
 * Opens an order with its first item. Checks first that the staff member may sell, so a refused
 * item leaves no empty order behind.
 */
export async function openOrderWithItem(
  ctx: PosContext,
  staffId: string,
  table: { channel: SalesChannel; tableNumber?: string; tableId?: string },
  choice: ItemChoice,
): Promise<Order> {
  await assertCanSell(ctx, staffId);
  await checkItemPrice(ctx, staffId, choice.product, choice.price);
  measuredLine(choice.product, choice.quantity, choice.modifiers, choice.tare);
  const opened = await openOrder(ctx, staffId, table);
  return addItem(ctx, staffId, opened.id, choice);
}

export async function changeItem(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  change: EventPayloads["order.item_changed"],
): Promise<Order> {
  return record(ctx, staffId, orderId, "order.item_changed", change);
}

export async function voidItem(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  lineId: string,
  reason: string,
): Promise<Order> {
  return record(ctx, staffId, orderId, "order.item_voided", { lineId, reason });
}

export async function setBillDiscount(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  discount: Discount | null,
): Promise<Order> {
  return record(ctx, staffId, orderId, "order.discount_applied", {
    target: { kind: "bill" },
    discount,
  });
}

export async function setLineDiscount(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  lineId: string,
  discount: Discount | null,
): Promise<Order> {
  return record(ctx, staffId, orderId, "order.discount_applied", {
    target: { kind: "line", lineId },
    discount,
  });
}

export type Tender =
  | { method: "cash"; tendered: Money }
  | {
      method: Exclude<PaymentMethod, "cash">;
      amount?: Money;
      reference?: string;
      /** The card's last 4 digits, when the payment type asks for them (M12). */
      last4?: string;
      /** A payment type, the owner's or a hub plugin's (ADR 0018), its name as shown. */
      tender?: { id: string; name: string };
    };

export type PaymentResult = {
  order: Order;
  change: Money;
  /** The whole order is paid and closed. */
  closed: boolean;
  /** On a split bill: the part this payment paid in full, now with its receipt. */
  partClosed?: string;
};

/**
 * Takes a payment. Cash that settles the balance is rounded (only the cash
 * part of a bill is ever rounded) and gives change; less cash than due is a
 * part-payment. Other methods pay the amount given, at most the balance.
 * When nothing is left to pay, the order closes with the next receipt number.
 * Payments and the close are stamped with the device's open shift; when shifts
 * are required and none is open, nothing is recorded.
 *
 * On a split bill (ADR 0025) the payment goes to `partId`, and the balance and
 * rounding are that part's. A part paid in full gets its receipt (the order's
 * number and the part's, e.g. `KL1-T1-0042/2`); the order closes with its last part.
 */
export async function pay(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  tender: Tender,
  partId?: string,
): Promise<PaymentResult> {
  const before = await getOrder(ctx, orderId);
  if (before.split && partId === undefined) throw new Error("Choose the part this pays");
  const part =
    partId === undefined ? undefined : orderParts(before).find((p) => p.partId === partId);
  if (partId !== undefined && !part) throw new Error(`This bill has no part ${partId}`);
  const balance = part ? part.balance : orderBalance(before);
  if (before.status !== "open" || balance <= 0 || part?.closed) {
    throw new Error("Nothing is left to pay on this order");
  }
  await assertNoOpenAttempt(ctx, orderId);
  const shift = await shiftForPayment(ctx);
  const inShift = shift ? { shiftId: shift.id } : {};

  let payment: EventPayloads["order.payment_recorded"];
  let change: Money = ZERO;
  if (tender.method === "cash") {
    const due = cashDue(balance, { increment: await cashRoundingIncrement(ctx) });
    const settles = tender.tendered >= due.due;
    if (settles) change = changeFor(tender.tendered, due.due);
    payment = {
      paymentId: newId(),
      method: "cash",
      amount: settles ? due.due : tender.tendered,
      rounding: settles ? due.rounding : ZERO,
      tendered: tender.tendered,
      change,
      ...inShift,
      ...(partId !== undefined && { partId }),
    };
  } else {
    const amount = tender.amount !== undefined && tender.amount < balance ? tender.amount : balance;
    payment = {
      paymentId: newId(),
      method: tender.method,
      amount,
      rounding: ZERO,
      ...(tender.reference?.trim() && { reference: tender.reference.trim() }),
      ...(tender.last4 && { last4: tender.last4 }),
      ...inShift,
      ...(tender.tender && { tender: tender.tender }),
      ...(partId !== undefined && { partId }),
    };
  }

  return recordPayment(ctx, staffId, orderId, payment, change);
}

/**
 * Records a payment already worked out (from `pay`, or an integrated payment's approval)
 * and closes the part or the order when nothing is left to pay on it, with the next
 * receipt number, in the payment's shift.
 */
export async function recordPayment(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  payment: EventPayloads["order.payment_recorded"],
  change: Money = ZERO,
): Promise<PaymentResult> {
  const { partId } = payment;
  const inShift = payment.shiftId ? { shiftId: payment.shiftId } : {};
  const paid = await record(ctx, staffId, orderId, "order.payment_recorded", payment);
  if (partId !== undefined) {
    const left = orderParts(paid).find((p) => p.partId === partId)?.balance ?? 0;
    if (left > 0) return { order: paid, change, closed: false };
    // The order's receipt number comes with its first part to be paid; the others share it.
    const first = Object.values(paid.split?.closed ?? {})[0];
    const receiptNumber = first?.receiptNumber ?? (await takeReceiptNumber(ctx));
    let after = await record(ctx, staffId, orderId, "order.part_closed", {
      partId,
      receiptNumber,
      ...inShift,
    });
    if (orderParts(after).every((p) => p.closed)) {
      after = await record(ctx, staffId, orderId, "order.closed", { receiptNumber, ...inShift });
    }
    return { order: after, change, closed: after.status === "closed", partClosed: partId };
  }
  if (orderBalance(paid) > 0) return { order: paid, change, closed: false };

  const receiptNumber = await takeReceiptNumber(ctx);
  const closed = await record(ctx, staffId, orderId, "order.closed", { receiptNumber, ...inShift });
  return { order: closed, change, closed: true };
}

/**
 * An order can't take another payment while one of its integrated payments (ADR 0027) is
 * waiting for an answer: the customer could be charged twice.
 */
export class PaymentInProgressError extends Error {
  readonly attemptId: string;

  constructor(attemptId: string) {
    super("A payment on this order is still waiting for an answer");
    this.name = "PaymentInProgressError";
    this.attemptId = attemptId;
  }
}

export async function assertNoOpenAttempt(ctx: PosContext, orderId: string): Promise<void> {
  const [open] = await openAttempts(ctx.db, orderId);
  if (open) throw new PaymentInProgressError(open.id);
}

/** The next receipt number on this device today. */
async function takeReceiptNumber(ctx: PosContext): Promise<string> {
  const [outlet, device] = await Promise.all([currentOutlet(ctx), currentDevice(ctx)]);
  return nextReceiptNumber(ctx.db, {
    outletCode: outlet.code,
    deviceId: device.id,
    localDate: isoWithOffset(ctx.now()).slice(0, 10),
  });
}

/** The outlet's cash rounding increment in sen, or the country pack's. */
export async function cashRoundingIncrement(ctx: PosContext): Promise<number> {
  const outlet = await currentOutlet(ctx);
  return outlet.cashRoundingIncrement ?? ctx.pack.cashRounding.increment;
}
