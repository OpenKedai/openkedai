import type { AttemptState, PaymentOutcome } from "@openkedai/core";
import { money } from "@openkedai/events";
import { z } from "zod";

/**
 * The hub's payment protocol (ADR 0027): a device asks the hub to take an integrated
 * payment, then asks how it stands, or to cancel it. The attempt's id is the key: asking to
 * start it again answers where it stands instead of charging twice.
 */

const id = z.string().min(1).max(64);
const ref = z.string().trim().min(1).max(200);

export const paymentStartSchema = z.strictObject({
  attemptId: id,
  /** `<plugin>:<id>`, one of the hub's integrated tenders. */
  tenderId: z.string().min(3).max(81),
  orderId: id,
  /** In sen. */
  amount: z.number().int().min(1).max(100_000_000),
});
export type PaymentStart = z.infer<typeof paymentStartSchema>;

/** A provider's answer, checked before the hub stores it or a device uses it. */
export const paymentOutcomeSchema = z.discriminatedUnion("state", [
  z.strictObject({
    state: z.literal("pending"),
    ref: ref.optional(),
    display: z
      .strictObject({
        qr: z.string().min(1).max(2000).optional(),
        expiresAt: z.string().max(40).optional(),
      })
      .optional(),
  }),
  z.strictObject({
    state: z.literal("approved"),
    amount: money.refine((value) => value >= 0, "Expected zero or more"),
    ref,
    authCode: z.string().max(40).optional(),
    cardBrand: z.string().max(40).optional(),
    last4: z.string().max(4).optional(),
    terminalId: z.string().max(200).optional(),
  }),
  z.strictObject({
    state: z.enum(["declined", "cancelled"]),
    reason: z.string().max(500).optional(),
  }),
  z.strictObject({ state: z.literal("unknown"), reason: z.string().max(500).optional() }),
]) satisfies z.ZodType<PaymentOutcome, unknown>;

/** The hub's answer about an attempt: its state there, and the provider's last answer. */
export type PaymentReply = { attemptId: string; state: AttemptState; outcome: PaymentOutcome };
