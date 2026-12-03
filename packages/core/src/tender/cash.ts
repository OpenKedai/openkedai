import type { CashRoundingRule } from "../country";
import { add, type Money, roundToIncrement, subtract, sum, ZERO } from "../money";

export type CashDue = {
  /** The balance the cash settles, before rounding. */
  remainder: Money;
  /** What the customer pays in cash. */
  due: Money;
  /** due − remainder. Stored on the payment and printed on the receipt. */
  rounding: Money;
};

/**
 * Rounds the amount settled in cash (Bank Negara's 5-sen rounding for Malaysia).
 * Only the cash part of a bill is rounded; card, QR and e-wallet never are.
 */
export function cashDue(remainder: Money, rule: CashRoundingRule): CashDue {
  const due = roundToIncrement(remainder, rule.increment);
  return { remainder, due, rounding: subtract(due, remainder) };
}

export type RecordedPayment = {
  /** Amount paid towards the bill (for cash, after rounding). */
  amount: Money;
  /** Cash rounding adjustment included in `amount`, if any. */
  rounding?: Money;
};

/** What is still owed: total + rounding adjustments − payments. */
export function balanceDue(total: Money, payments: readonly RecordedPayment[]): Money {
  const rounding = sum(payments.map((payment) => payment.rounding ?? ZERO));
  const paid = sum(payments.map((payment) => payment.amount));
  return subtract(add(total, rounding), paid);
}

/** Change to give back for cash tendered against what is due. */
export function changeFor(tendered: Money, due: Money): Money {
  if (tendered < due) throw new RangeError(`Tendered ${tendered} is less than the ${due} due`);
  return subtract(tendered, due);
}
