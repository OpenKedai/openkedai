import { describe, expect, it } from "vitest";
import { sen } from "../money";
import {
  type AttemptState,
  approvedPayment,
  attemptStateAfter,
  isSettled,
  type PaymentAttempt,
  type PaymentOutcome,
} from "./attempt";

const attempt: PaymentAttempt = {
  id: "01ATTEMPT",
  orderId: "o1",
  tenderId: "stripe:reader",
  tenderName: "Card reader",
  method: "card",
  amount: sen(1870),
  state: "pending",
};

const approved: PaymentOutcome = {
  state: "approved",
  amount: sen(1870),
  ref: "pi_123",
  authCode: "A1B2C3",
  cardBrand: "visa",
  last4: "4242",
  terminalId: "tmr_1",
};

describe("attemptStateAfter", () => {
  it("follows the provider's answer while pending, and keeps waiting when it can't tell", () => {
    expect(attemptStateAfter("pending", approved)).toBe("approved");
    expect(attemptStateAfter("pending", { state: "declined", reason: "Insufficient" })).toBe(
      "declined",
    );
    expect(attemptStateAfter("pending", { state: "cancelled" })).toBe("cancelled");
    expect(attemptStateAfter("pending", { state: "pending" })).toBe("pending");
    expect(attemptStateAfter("pending", { state: "unknown", reason: "timeout" })).toBe("pending");
  });

  it("never undoes an approval or a settled attempt", () => {
    const settled: AttemptState[] = ["declined", "cancelled", "recorded", "abandoned"];
    for (const state of settled) {
      expect(isSettled(state)).toBe(true);
      expect(attemptStateAfter(state, approved)).toBe(state);
    }
    expect(isSettled("pending")).toBe(false);
    expect(isSettled("approved")).toBe(false);
    // A later "declined" can't take back money the provider said it took.
    expect(attemptStateAfter("approved", { state: "declined" })).toBe("approved");
    expect(attemptStateAfter("approved", { state: "unknown" })).toBe("approved");
  });
});

describe("approvedPayment", () => {
  it("records what the provider took, with the attempt's id as the payment's", () => {
    expect(approvedPayment({ ...attempt, shiftId: "s1", partId: "p2" }, approved)).toEqual({
      paymentId: "01ATTEMPT",
      method: "card",
      amount: 1870,
      rounding: 0,
      tender: { id: "stripe:reader", name: "Card reader" },
      shiftId: "s1",
      partId: "p2",
      authCode: "A1B2C3",
      cardBrand: "visa",
      last4: "4242",
      provider: { id: "stripe", ref: "pi_123", terminalId: "tmr_1" },
    });
  });

  it("keeps only what is safe and present, and the amount the provider took", () => {
    expect(
      approvedPayment(attempt, {
        state: "approved",
        amount: sen(1800),
        ref: "pr_9",
        last4: "4242424242424242",
        cardBrand: " ",
      }),
    ).toEqual({
      paymentId: "01ATTEMPT",
      method: "card",
      amount: 1800,
      rounding: 0,
      tender: { id: "stripe:reader", name: "Card reader" },
      provider: { id: "stripe", ref: "pr_9" },
    });
  });
});
