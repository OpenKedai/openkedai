import { type Money, negate, subtract, sum, ZERO } from "../money";
import { type Order, orderBill, orderLineAmount, type Stamp } from "../order";
import {
  byMethod,
  byTender,
  type MethodTotal,
  type SalesTotals,
  salesTotals,
  type TenderTotal,
} from "../report/totals";
import type { Shift } from "./types";

/**
 * A shift's report: an X-report while the shift is open, a Z-report once it is
 * closed. Amounts are in sen; screens and printers only format them.
 */
export type ShiftReport = {
  kind: "X" | "Z";
  shiftId: string;
  number: number;
  deviceId: string;
  opened: Stamp;
  closed?: Stamp;
  /** The orders that closed in this shift, totalled as their bills. */
  sales: SalesTotals;
  /** Cash rounding on the payments taken in this shift. */
  rounding: Money;
  /**
   * Payments taken in this shift, by method, with each payment type on its own row within its
   * method (methods with none are left out).
   */
  tenders: TenderTotal[];
  collected: Money;
  refunds: MethodTotal[];
  refunded: Money;
  /** Voided lines on the orders that closed in this shift, at their amount before discounts. */
  voids: { count: number; amount: Money };
  /** Orders that closed in this shift with a discount, and the discounts' total. */
  discounts: { count: number; amount: Money };
  /** Open orders when the report was made (passed in: they aren't part of the shift yet). */
  openOrders: number;
  cash: {
    openingFloat: Money;
    /** Cash payments, after rounding and change. */
    sales: Money;
    refunds: Money;
    paidIn: Money;
    paidOut: Money;
    /** openingFloat + sales − refunds + paidIn − paidOut. */
    expected: Money;
    /** Set once the shift is closed. */
    counted?: Money;
    /** counted − expected: negative when cash is short. */
    variance?: Money;
  };
};

/**
 * Builds a shift's report. `orders` are the orders with any event in the shift,
 * in any order. An order's sales count in the shift it closed in; its payments
 * and refunds count in the shift they were taken in, so a table opened before a
 * shift change is reported once.
 */
export function shiftReport(
  shift: Shift,
  orders: readonly Order[],
  { openOrders = 0 }: { openOrders?: number } = {},
): ShiftReport {
  const sold = orders.filter((order) => order.closed?.shiftId === shift.id);
  const bills = sold.map(orderBill);
  const payments = orders.flatMap((order) => order.payments).filter(inShift(shift));
  const refunds = orders.flatMap((order) => order.refunds).filter(inShift(shift));
  const voided = sold.flatMap((order) => order.lines.filter((line) => line.voided));

  const total = <T>(items: readonly T[], pick: (item: T) => Money) => sum(items.map(pick));
  const tenders = byTender(payments);
  const refundTotals = byMethod(refunds);
  const cashSales = cashOf(byMethod(payments));
  const cashRefunds = cashOf(refundTotals);
  const paidIn = total(movements(shift, "in"), (movement) => movement.amount);
  const paidOut = total(movements(shift, "out"), (movement) => movement.amount);
  const expected = sum([
    shift.openingFloat,
    cashSales,
    negate(cashRefunds),
    paidIn,
    negate(paidOut),
  ]);
  const counted = shift.closed?.countedCash;

  return {
    kind: shift.status === "closed" ? "Z" : "X",
    shiftId: shift.id,
    number: shift.number,
    deviceId: shift.deviceId,
    opened: shift.opened,
    ...(shift.closed && { closed: { at: shift.closed.at, by: shift.closed.by } }),
    sales: salesTotals(bills),
    rounding: total(payments, (payment) => payment.rounding),
    tenders,
    collected: total(tenders, (tender) => tender.amount),
    refunds: refundTotals,
    refunded: total(refundTotals, (refund) => refund.amount),
    voids: { count: voided.length, amount: total(voided, orderLineAmount) },
    discounts: {
      count: bills.filter((bill) => bill.discountTotal > 0).length,
      amount: total(bills, (bill) => bill.discountTotal),
    },
    openOrders,
    cash: {
      openingFloat: shift.openingFloat,
      sales: cashSales,
      refunds: cashRefunds,
      paidIn,
      paidOut,
      expected,
      ...(counted !== undefined && { counted, variance: subtract(counted, expected) }),
    },
  };
}

const inShift =
  (shift: Shift) =>
  (entry: { shiftId?: string }): boolean =>
    entry.shiftId === shift.id;

function movements(shift: Shift, direction: "in" | "out") {
  return shift.movements.filter((movement) => movement.direction === direction);
}

function cashOf(totals: readonly MethodTotal[]): Money {
  return totals.find((entry) => entry.method === "cash")?.amount ?? ZERO;
}
