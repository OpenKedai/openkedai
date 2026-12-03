import { type HubClient, HubError } from "@openkedai/api-client";
import type { PaymentAttempt, PaymentOutcome } from "@openkedai/core";

/**
 * Something that takes integrated payments (ADR 0027). Every call answers with an outcome,
 * never throws: anything it can't tell is `unknown`, and the attempt is asked about again.
 * Today the hub is the only driver; app-to-app drivers (a provider's own app) plug in here.
 */
export type PaymentDriver = {
  start(attempt: PaymentAttempt): Promise<PaymentOutcome>;
  status(attempt: PaymentAttempt): Promise<PaymentOutcome>;
  cancel(attempt: PaymentAttempt): Promise<PaymentOutcome>;
};

/**
 * Payments relayed by the hub to the plugin that takes them. The hub keeps its own record
 * of each attempt, so asking it to start one again only answers where it stands.
 */
export function hubDriver(client: HubClient): PaymentDriver {
  const answer = async (
    call: () => Promise<{ outcome: PaymentOutcome }>,
    refused: PaymentOutcome,
  ): Promise<PaymentOutcome> => {
    try {
      return (await call()).outcome;
    } catch (error) {
      // The hub said no before anything reached a provider: nothing was taken.
      if (error instanceof HubError && error.kind === "rejected") return refused;
      const reason = error instanceof Error ? error.message : String(error);
      return { state: "unknown", reason };
    }
  };
  return {
    start: (attempt) =>
      answer(
        () =>
          client.startPayment({
            attemptId: attempt.id,
            tenderId: attempt.tenderId,
            orderId: attempt.orderId,
            amount: attempt.amount,
          }),
        { state: "declined", reason: "The hub can't take this payment type" },
      ),
    status: (attempt) =>
      answer(() => client.paymentStatus(attempt.id), {
        state: "unknown",
        reason: "The hub has no record of this payment",
      }),
    cancel: (attempt) =>
      answer(() => client.cancelPayment(attempt.id), {
        state: "unknown",
        reason: "The hub has no record of this payment",
      }),
  };
}
