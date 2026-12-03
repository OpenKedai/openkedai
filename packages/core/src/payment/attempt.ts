import type { OrderPaymentRecorded, PaymentMethod } from "../events";
import { type Money, ZERO } from "../money";

/** What the cashier sees while a payment waits, e.g. a DuitNow QR for the exact amount. */
export type PaymentDisplay = {
  /** QR code contents for the customer to scan. */
  qr?: string;
  /** When the QR stops working (ISO-8601). */
  expiresAt?: string;
};

/**
 * A provider's answer about a payment (ADR 0027).
 *
 * - `pending`: still going (the card is not tapped yet, the QR not paid); `ref` is the
 *   provider's id so far;
 * - `approved`: money taken: `amount` is what the provider took, `ref` its own id;
 * - `declined` or `cancelled`: no money taken;
 * - `unknown`: the provider couldn't be asked (timeout, no network); ask again.
 */
export type PaymentOutcome =
  | { state: "pending"; ref?: string; display?: PaymentDisplay }
  | {
      state: "approved";
      amount: Money;
      ref: string;
      authCode?: string;
      cardBrand?: string;
      last4?: string;
      terminalId?: string;
    }
  | { state: "declined" | "cancelled"; reason?: string }
  | { state: "unknown"; reason?: string };

/**
 * Where an attempt stands: `pending` and `approved` (approved but not recorded yet) are
 * still open; `declined`, `cancelled`, `recorded` (its payment is in the log) and
 * `abandoned` (a manager said the customer didn't pay) are settled.
 */
export type AttemptState =
  | "pending"
  | "approved"
  | "declined"
  | "cancelled"
  | "recorded"
  | "abandoned";

/** One try at an integrated payment. Its id becomes the payment's id. */
export type PaymentAttempt = {
  id: string;
  orderId: string;
  /** On a split bill (ADR 0025), the part it pays. */
  partId?: string;
  /** The payment type, `<plugin>:<id>`, and its name as shown. */
  tenderId: string;
  tenderName: string;
  method: Exclude<PaymentMethod, "cash">;
  /** What was asked for, in sen. */
  amount: Money;
  shiftId?: string;
  state: AttemptState;
  outcome?: PaymentOutcome;
};

const SETTLED: readonly AttemptState[] = ["declined", "cancelled", "recorded", "abandoned"];

export function isSettled(state: AttemptState): boolean {
  return SETTLED.includes(state);
}

/**
 * An attempt's state after an answer. A settled attempt never changes, and an approval is
 * never taken back: money the provider said it took stays taken until it is recorded.
 */
export function attemptStateAfter(state: AttemptState, outcome: PaymentOutcome): AttemptState {
  if (state !== "pending") return state;
  switch (outcome.state) {
    case "approved":
    case "declined":
    case "cancelled":
      return outcome.state;
    default:
      return "pending";
  }
}

/**
 * The payment to record for an approved attempt: the provider's amount and details, with
 * the attempt's id as the payment's id, so recording it twice is refused. Only the card's
 * last 4 digits are kept, and only when they are 4 digits.
 */
export function approvedPayment(
  attempt: PaymentAttempt,
  outcome: Extract<PaymentOutcome, { state: "approved" }>,
): OrderPaymentRecorded {
  const kept = (value: string | undefined) => value?.trim() || undefined;
  const authCode = kept(outcome.authCode);
  const cardBrand = kept(outcome.cardBrand);
  const last4 = outcome.last4 && /^\d{4}$/.test(outcome.last4) ? outcome.last4 : undefined;
  const terminalId = kept(outcome.terminalId);
  return {
    paymentId: attempt.id,
    method: attempt.method,
    amount: outcome.amount,
    rounding: ZERO,
    tender: { id: attempt.tenderId, name: attempt.tenderName },
    ...(attempt.shiftId !== undefined && { shiftId: attempt.shiftId }),
    ...(attempt.partId !== undefined && { partId: attempt.partId }),
    ...(authCode && { authCode }),
    ...(cardBrand && { cardBrand }),
    ...(last4 && { last4 }),
    provider: {
      id: attempt.tenderId.split(":")[0] as string,
      ref: outcome.ref,
      ...(terminalId && { terminalId }),
    },
  };
}
