import {
  approvedPayment,
  attemptStateAfter,
  type Money,
  orderBalance,
  orderParts,
  type PaymentOutcome,
  type Tender,
} from "@openkedai/core";
import {
  createAttempt,
  loadAttempt,
  newId,
  openAttempts,
  type StoredAttempt,
  updateAttempt,
} from "@openkedai/db";
import { type PosContext, scopeOf } from "../context";
import { assertNoOpenAttempt, getOrder, type PaymentResult, recordPayment } from "../orders";

export { assertNoOpenAttempt, PaymentInProgressError } from "../orders";

import { shiftForPayment } from "../shifts";
import type { PaymentDriver } from "./driver";

/** Where an attempt stands after an answer, and the payment's result once it is recorded. */
export type AttemptView = {
  attempt: StoredAttempt;
  outcome: PaymentOutcome;
  /** Set once the approved payment is in the log. */
  paid?: PaymentResult;
};

/**
 * Starts an integrated payment (ADR 0027): the attempt is written on this device before
 * the driver is asked anything, so an app killed now finds it again on the next start.
 * Its id becomes the payment's id, so it can't be recorded twice.
 */
export async function startPayment(
  ctx: PosContext,
  driver: PaymentDriver,
  staffId: string,
  orderId: string,
  tender: Tender & { name: string },
  options: { amount?: Money; partId?: string } = {},
): Promise<AttemptView> {
  await assertNoOpenAttempt(ctx, orderId);
  const order = await getOrder(ctx, orderId);
  const { partId } = options;
  if (order.split && partId === undefined) throw new Error("Choose the part this pays");
  const part =
    partId === undefined ? undefined : orderParts(order).find((p) => p.partId === partId);
  const balance = part ? part.balance : orderBalance(order);
  if (order.status !== "open" || balance <= 0 || part?.closed) {
    throw new Error("Nothing is left to pay on this order");
  }
  const shift = await shiftForPayment(ctx);
  const amount =
    options.amount !== undefined && options.amount < balance ? options.amount : balance;
  const attempt = await createAttempt(ctx.db, scopeOf(ctx), {
    id: newId(),
    orderId,
    ...(partId !== undefined && { partId }),
    tenderId: tender.id,
    tenderName: tender.name,
    method: tender.method,
    amount,
    ...(shift && { shiftId: shift.id }),
    state: "pending",
    deviceId: ctx.deviceId,
    staffId,
  });
  return settle(ctx, attempt, await driver.start(attempt));
}

/** Asks how an attempt stands now (the checkout asks every second or two while it waits). */
export async function checkPayment(
  ctx: PosContext,
  driver: PaymentDriver,
  attemptId: string,
): Promise<AttemptView> {
  return one(attemptId, async () => {
    const attempt = await required(ctx, attemptId);
    if (attempt.state !== "pending") return settle(ctx, attempt, lastOutcome(attempt));
    return settle(ctx, attempt, await driver.status(attempt));
  });
}

/** The cashier gives up waiting. The answer says how it really ended: it may have paid. */
export async function cancelPayment(
  ctx: PosContext,
  driver: PaymentDriver,
  attemptId: string,
): Promise<AttemptView> {
  return one(attemptId, async () => {
    const attempt = await required(ctx, attemptId);
    if (attempt.state !== "pending") return settle(ctx, attempt, lastOutcome(attempt));
    return settle(ctx, attempt, await driver.cancel(attempt));
  });
}

/**
 * After a restart, or coming back to the app: asks about every unsettled attempt and
 * records the ones that were paid. What it still can't tell stays open, for the cashier or
 * a manager to resolve.
 */
export async function recoverPayments(
  ctx: PosContext,
  driver: PaymentDriver,
): Promise<AttemptView[]> {
  const views: AttemptView[] = [];
  for (const attempt of await openAttempts(ctx.db)) {
    views.push(await checkPayment(ctx, driver, attempt.id));
  }
  return views;
}

/** Integrated payments on this device still waiting for an answer, oldest first. */
export function unsettledPayments(ctx: PosContext, orderId?: string): Promise<StoredAttempt[]> {
  return openAttempts(ctx.db, orderId);
}

/**
 * A manager settles an attempt the provider can't answer about (ADR 0027): `paid` when
 * the provider's dashboard or the customer's receipt shows the money arrived (the payment
 * is recorded with the reference given), `notPaid` when it didn't.
 */
export async function resolvePayment(
  ctx: PosContext,
  attemptId: string,
  resolution: { paid: true; reference: string } | { paid: false },
): Promise<AttemptView> {
  return one(attemptId, async () => {
    const attempt = await required(ctx, attemptId);
    if (attempt.state !== "pending") return settle(ctx, attempt, lastOutcome(attempt));
    if (!resolution.paid) {
      await updateAttempt(ctx.db, attempt.id, "abandoned");
      return { attempt: { ...attempt, state: "abandoned" }, outcome: { state: "cancelled" } };
    }
    const reference = resolution.reference.trim();
    if (!reference) throw new Error("A reference is needed");
    return settle(ctx, attempt, { state: "approved", amount: attempt.amount, ref: reference });
  });
}

/** Stores an answer, and records the payment once approved (once only). */
async function settle(
  ctx: PosContext,
  attempt: StoredAttempt,
  outcome: PaymentOutcome,
): Promise<AttemptView> {
  const state = attemptStateAfter(attempt.state, outcome);
  if (state !== attempt.state || outcome.state !== "unknown") {
    await updateAttempt(
      ctx.db,
      attempt.id,
      state,
      outcome.state === "unknown" ? undefined : outcome,
    );
  }
  const current = { ...attempt, state, ...(outcome.state !== "unknown" && { outcome }) };
  if (state !== "approved") return { attempt: current, outcome };
  const approved = current.outcome;
  if (approved?.state !== "approved") return { attempt: current, outcome };

  const order = await getOrder(ctx, attempt.orderId);
  if (order.payments.some((payment) => payment.paymentId === attempt.id)) {
    // Recorded before the app could note it: just note it now.
    await updateAttempt(ctx.db, attempt.id, "recorded");
    return { attempt: { ...current, state: "recorded" }, outcome: approved };
  }
  const paid = await recordPayment(
    ctx,
    attempt.staffId,
    attempt.orderId,
    approvedPayment(attempt, approved),
  );
  await updateAttempt(ctx.db, attempt.id, "recorded");
  return { attempt: { ...current, state: "recorded" }, outcome: approved, paid };
}

/** What is being done with each attempt now, so the next question waits for the answer. */
const busy = new Map<string, Promise<unknown>>();

/**
 * Runs one question about an attempt at a time. The waiting checkout and a recovery (on
 * coming back to the app) can ask together; only one of them may record the payment, so its
 * receipt prints once.
 */
function one<T>(attemptId: string, work: () => Promise<T>): Promise<T> {
  const before = busy.get(attemptId) ?? Promise.resolve();
  const result = before.then(work, work);
  const done = result.catch(() => undefined);
  busy.set(attemptId, done);
  void done.then(() => {
    if (busy.get(attemptId) === done) busy.delete(attemptId);
  });
  return result;
}

function lastOutcome(attempt: StoredAttempt): PaymentOutcome {
  return attempt.outcome ?? { state: "unknown" };
}

async function required(ctx: PosContext, attemptId: string): Promise<StoredAttempt> {
  const attempt = await loadAttempt(ctx.db, attemptId);
  if (!attempt) throw new Error(`No payment attempt ${attemptId}`);
  return attempt;
}
