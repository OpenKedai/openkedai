import {
  billableLines,
  cashDue,
  changeFor,
  MEASURE_SCALE,
  type Money,
  type Order,
  orderBalance,
  orderBill,
  orderParts,
} from "@openkedai/core";
import type {
  DisplayLine,
  DisplayOrder,
  DisplayPayment,
  DisplayQr,
  DisplayState,
} from "@openkedai/sync";

/**
 * What the customer display shows (ADR 0041), built from the order on the till's screen and the
 * checkout's own state. Amounts come from core's bill, parts and cash rounding, never computed
 * again. Nothing about staff, notes, order fields or tables goes in: the output has only the
 * fields `displayStateSchema` names.
 */

export type DisplayPaymentInput = {
  partId?: string;
  method?: "cash" | "card" | "qr" | "other";
  /** Cash typed by the cashier. */
  tendered?: Money;
  qr?: DisplayQr;
};

export type DisplayInput = {
  order: Order | null;
  /** Set by the checkout while it is open for this order. */
  payment: DisplayPaymentInput | null;
  /** Set when an order or part closed on this device; shown for THANKS_MS. */
  thanks: { paid: Money; change: Money; at: number } | null;
  locked: boolean;
};

/** How long a thank-you stays, in ms. */
export const THANKS_MS = 15_000;

/** The most lines a state carries: the newest, with `moreLines` for the rest. */
export const DISPLAY_MAX_LINES = 300;

/** A display state without the publisher's `session` and `seq`. */
export type DisplaySnapshot = Omit<DisplayState, "session" | "seq">;

const IDLE: DisplaySnapshot = { phase: "idle" };

/**
 * Idle when locked, with no order or none of its lines left, or once it is closed; a thank-you
 * for `THANKS_MS` after a close on this device (unless an order opened since); the payment while the checkout is open for the
 * order; else the order.
 */
export function displayStateFor(
  input: DisplayInput,
  ctx: { cashIncrement: number; now: number },
): DisplaySnapshot {
  if (input.locked) return IDLE;
  const { thanks, order, payment } = input;
  // A thank-you stays its time, also between a split bill's parts, unless a new order was
  // opened after it.
  const newer = order !== null && Date.parse(order.opened.at) > (thanks?.at ?? 0);
  if (thanks && !newer && ctx.now - thanks.at >= 0 && ctx.now - thanks.at < THANKS_MS) {
    return { phase: "thanks", thanks: { paid: thanks.paid, change: thanks.change } };
  }
  if (order?.status !== "open" || billableLines(order).length === 0) return IDLE;
  const shown = displayOrder(order);
  if (!payment) return { phase: "order", order: shown };
  return { phase: "payment", order: shown, payment: displayPayment(order, payment, ctx) };
}

function displayOrder(order: Order): DisplayOrder {
  const bill = orderBill(order);
  // orderBill() prices exactly the order's billable lines, in order.
  const lines = billableLines(order).map((line, index): DisplayLine => {
    const billLine = bill.lines[index];
    const discount = billLine?.discount ?? 0;
    return {
      id: line.lineId.slice(0, 40),
      name: line.name.slice(0, 100),
      // A weighed line's quantity is thousandths of its unit (ADR 0039): the display gets the
      // decimal and the unit (0.346 kg), never 346.
      quantity: line.unit ? line.quantity / MEASURE_SCALE : line.quantity,
      ...(line.unit && { unit: line.unit }),
      options: line.modifiers.slice(0, 20).map((modifier) => modifier.name.slice(0, 100)),
      amount: billLine?.amount ?? 0,
      ...(discount > 0 && { discount }),
    };
  });
  const more = lines.length - DISPLAY_MAX_LINES;
  return {
    lines: more > 0 ? lines.slice(more) : lines,
    ...(more > 0 && { moreLines: more }),
    subtotal: bill.itemsTotal,
    discountTotal: bill.discountTotal,
    serviceCharge: { rateBasisPoints: order.serviceChargeBasisPoints, amount: bill.serviceCharge },
    taxes: bill.taxes.map(({ code, rateBasisPoints, tax }) => ({ code, rateBasisPoints, tax })),
    pricesIncludeTax: order.pricing === "inclusive",
    total: bill.total,
  };
}

function displayPayment(
  order: Order,
  input: DisplayPaymentInput,
  ctx: { cashIncrement: number },
): DisplayPayment {
  const parts = orderParts(order);
  const index = parts.findIndex((part) => part.partId === input.partId);
  const part = parts[index];
  const balance = part ? part.balance : orderBalance(order);
  const due =
    input.method === "cash" ? cashDue(balance, { increment: ctx.cashIncrement }).due : balance;
  const tendered = input.method === "cash" ? input.tendered : undefined;
  return {
    due,
    ...(input.method && { method: input.method }),
    ...(tendered !== undefined && { tendered }),
    ...(tendered !== undefined && tendered >= due && { change: changeFor(tendered, due) }),
    ...(input.method === "qr" && input.qr && { qr: input.qr }),
    ...(part && { part: { number: part.number, count: parts.length } }),
  };
}
