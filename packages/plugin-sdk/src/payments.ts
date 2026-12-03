import type { PluginContext } from "./types";

/**
 * A payment the POS asks a plugin to take (ADR 0027), for example on a card reader or as a
 * DuitNow QR for the exact amount. Amounts are integer sen.
 */
export type PaymentRequest = {
  /**
   * The attempt's id: the same each time the POS asks about this payment. Pass it to the
   * provider as the idempotency key or reference, so a retry never charges twice.
   */
  attemptId: string;
  /** The plugin's own tender id (as in `contributes`, without the plugin prefix). */
  tenderId: string;
  orderId: string;
  /** In sen; more than 0. */
  amount: number;
  /** ISO 4217, e.g. `MYR`. */
  currency: string;
  /** The provider's id for the payment, from the last outcome that gave one. */
  ref?: string;
};

/**
 * What the provider said:
 *
 * - `pending`: still going; `ref` is the provider's id so far, `display` what the cashier
 *   shows (a QR for the customer to scan);
 * - `approved`: money taken; `amount` is what the provider took, `ref` its id;
 * - `declined` or `cancelled`: no money taken;
 * - `unknown`: the provider couldn't be asked; the POS asks again later.
 *
 * Never put card numbers here: only the last 4 digits and the brand.
 */
export type PaymentOutcome =
  | { state: "pending"; ref?: string; display?: { qr?: string; expiresAt?: string } }
  | {
      state: "approved";
      amount: number;
      ref: string;
      authCode?: string;
      cardBrand?: string;
      last4?: string;
      terminalId?: string;
    }
  | { state: "declined" | "cancelled"; reason?: string }
  | { state: "unknown"; reason?: string };

/**
 * Takes payments for the plugin's integrated tenders (`integrated: true` in `contributes`).
 * The hub calls these when a POS asks, stores every answer, and never calls `start` twice
 * for one attempt. Throwing counts as `unknown`.
 */
export type PaymentProvider = {
  start(request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome>;
  /** How the payment stands now (the POS asks every second or two while it waits). */
  status(request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome>;
  /** The cashier gave up waiting: stop the payment if it can still be stopped. */
  cancel(request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome>;
};
