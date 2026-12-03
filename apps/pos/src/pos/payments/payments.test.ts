import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PaymentAttempt, type PaymentOutcome, sen, type Tender } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { findStaffByPin, loadCatalog, openAttempts } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext, scopeOf } from "../context";
import { addItem, getOrder, openOrder, PaymentInProgressError, pay } from "../orders";
import { setUp } from "../setup";
import { openShift } from "../shifts";
import {
  cancelPayment,
  checkPayment,
  recoverPayments,
  resolvePayment,
  startPayment,
  unsettledPayments,
} from "./attempts";
import type { PaymentDriver } from "./driver";

const dir = mkdtempSync(join(tmpdir(), "openkedai-payments-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let file = 0;
let path: string;
let open: OpenDatabase;
let ctx: PosContext;
let staffId: string;
const clock = () => new Date("2026-10-27T04:30:00Z");

/** Loads the device from its database file, as the app does on every start. */
async function boot() {
  open = await openDatabase(path);
  const loaded = await loadPosContext(open.db, open.events, malaysia, clock);
  if (!loaded) throw new Error("not set up");
  ctx = loaded;
  staffId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
}

beforeEach(async () => {
  path = join(dir, `payments-${++file}.sqlite`);
  open = await openDatabase(path);
  await setUp(open.db, malaysia, {
    outletName: "Kedai",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: null,
    sampleMenu: true,
  });
  open.close();
  await boot();
  await openShift(ctx, staffId, sen(0));
});
afterEach(() => open.close());

/** A driver whose answers each test scripts; it records what it was asked. */
function scripted() {
  const calls: { kind: string; attempt: PaymentAttempt }[] = [];
  const answers: Record<"start" | "status" | "cancel", PaymentOutcome[]> = {
    start: [],
    status: [],
    cancel: [],
  };
  const answer = (kind: keyof typeof answers) => async (attempt: PaymentAttempt) => {
    calls.push({ kind, attempt });
    return answers[kind].shift() ?? { state: "pending" };
  };
  const driver: PaymentDriver = {
    start: answer("start"),
    status: answer("status"),
    cancel: answer("cancel"),
  };
  return { driver, calls, answers };
}

const reader: Tender & { name: string } = {
  id: "stripe:reader",
  name: "Card reader",
  method: "card",
  reference: "none",
  last4: "none",
  integrated: true,
};

const approved = (amount: number): PaymentOutcome => ({
  state: "approved",
  amount: sen(amount),
  ref: "pi_1",
  authCode: "A1B2C3",
  cardBrand: "visa",
  last4: "4242",
  terminalId: "tmr_1",
});

/** An order of one Nasi Lemak (RM12.90 incl. service charge and SST: RM14.96 due). */
async function order() {
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  const product = catalog.products.find((p) => p.name === "Nasi Lemak");
  if (!product) throw new Error("no product");
  const opened = await openOrder(ctx, staffId, { channel: "takeaway" });
  const added = await addItem(ctx, staffId, opened.id, { product, modifiers: [], quantity: 1 });
  return added;
}

describe("integrated payments on the POS (ADR 0027)", () => {
  it("takes a sale: waits, then records the provider's payment once and closes the order", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    const started = await startPayment(ctx, driver, staffId, sale.id, reader);
    expect(started.attempt.state).toBe("pending");
    const balance = started.attempt.amount;
    expect(balance).toBeGreaterThan(0);

    answers.status.push(approved(balance));
    const done = await checkPayment(ctx, driver, started.attempt.id);
    expect(done.attempt.state).toBe("recorded");
    expect(done.paid?.closed).toBe(true);
    const paid = await getOrder(ctx, sale.id);
    expect(paid.status).toBe("closed");
    expect(paid.payments).toEqual([
      expect.objectContaining({
        paymentId: started.attempt.id,
        method: "card",
        amount: balance,
        tender: { id: "stripe:reader", name: "Card reader" },
        authCode: "A1B2C3",
        last4: "4242",
        provider: { id: "stripe", ref: "pi_1", terminalId: "tmr_1" },
      }),
    ]);
    // Asking again changes nothing: never two payments.
    await checkPayment(ctx, driver, started.attempt.id);
    expect((await getOrder(ctx, sale.id)).payments).toHaveLength(1);
  });

  it("records nothing for a decline, and the cashier can try again", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    answers.start.push({ state: "declined", reason: "Do not honour" });
    const declined = await startPayment(ctx, driver, staffId, sale.id, reader);
    expect(declined).toMatchObject({
      attempt: { state: "declined" },
      outcome: { reason: "Do not honour" },
    });
    expect((await getOrder(ctx, sale.id)).payments).toEqual([]);
    const again = await startPayment(ctx, driver, staffId, sale.id, reader);
    expect(again.attempt.id).not.toBe(declined.attempt.id);
  });

  it("keeps waiting through a timeout, and blocks other payments on the order meanwhile", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    answers.start.push({ state: "unknown", reason: "Can't reach the hub" });
    const started = await startPayment(ctx, driver, staffId, sale.id, reader);
    expect(started.attempt.state).toBe("pending");
    await expect(
      pay(ctx, staffId, sale.id, { method: "cash", tendered: sen(5000) }),
    ).rejects.toThrow(PaymentInProgressError);
    await expect(startPayment(ctx, driver, staffId, sale.id, reader)).rejects.toThrow(
      PaymentInProgressError,
    );
    answers.status.push({ state: "unknown" }, approved(started.attempt.amount));
    expect((await checkPayment(ctx, driver, started.attempt.id)).attempt.state).toBe("pending");
    expect((await checkPayment(ctx, driver, started.attempt.id)).attempt.state).toBe("recorded");
  });

  it("after the app is killed mid-payment, finds the attempt and records it once", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    const started = await startPayment(ctx, driver, staffId, sale.id, reader);
    // The app dies here: nothing but the database survives.
    open.close();
    await boot();
    expect((await unsettledPayments(ctx)).map((a) => a.id)).toEqual([started.attempt.id]);
    answers.status.push(approved(started.attempt.amount));
    const recovered = await recoverPayments(ctx, driver);
    expect(recovered.map((view) => view.attempt.state)).toEqual(["recorded"]);
    expect((await getOrder(ctx, sale.id)).status).toBe("closed");
    expect(await unsettledPayments(ctx)).toEqual([]);
    // A second recovery finds nothing to do.
    expect(await recoverPayments(ctx, driver)).toEqual([]);
    expect((await getOrder(ctx, sale.id)).payments).toHaveLength(1);
  });

  it("records a payment once when the checkout and a recovery ask about it at the same time", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    const started = await startPayment(ctx, driver, staffId, sale.id, reader);
    answers.status.push(approved(started.attempt.amount), approved(started.attempt.amount));
    // Coming back to the app: the waiting checkout and the recovery both ask.
    const [checked, [recovered]] = await Promise.all([
      checkPayment(ctx, driver, started.attempt.id),
      recoverPayments(ctx, driver),
    ]);
    expect((await getOrder(ctx, sale.id)).payments).toHaveLength(1);
    // Exactly one of them recorded it, so the receipt prints once.
    expect([checked.paid, recovered?.paid].filter(Boolean)).toHaveLength(1);
  });

  it("notes a payment recorded just before the app died, without recording it again", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    const started = await startPayment(ctx, driver, staffId, sale.id, reader);
    answers.status.push(approved(started.attempt.amount));
    await checkPayment(ctx, driver, started.attempt.id);
    // As if the app died after the payment was stored but before the attempt was noted.
    const { updateAttempt } = await import("@openkedai/db");
    await updateAttempt(ctx.db, started.attempt.id, "approved");
    const [view] = await recoverPayments(ctx, driver);
    expect(view?.attempt.state).toBe("recorded");
    expect((await getOrder(ctx, sale.id)).payments).toHaveLength(1);
  });

  it("cancels, but a payment that got through anyway is recorded", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    const first = await startPayment(ctx, driver, staffId, sale.id, reader);
    answers.cancel.push({ state: "cancelled" });
    expect((await cancelPayment(ctx, driver, first.attempt.id)).attempt.state).toBe("cancelled");
    const second = await startPayment(ctx, driver, staffId, sale.id, reader);
    answers.cancel.push(approved(second.attempt.amount));
    const view = await cancelPayment(ctx, driver, second.attempt.id);
    expect(view.attempt.state).toBe("recorded");
    expect((await getOrder(ctx, sale.id)).payments.map((p) => p.paymentId)).toEqual([
      second.attempt.id,
    ]);
  });

  it("lets a manager settle what the provider can't answer: paid with a reference, or not", async () => {
    const { driver, answers } = scripted();
    const sale = await order();
    answers.start.push({ state: "unknown" });
    const lost = await startPayment(ctx, driver, staffId, sale.id, reader, {
      amount: sen(500),
    });
    expect(lost.attempt.amount).toBe(500);
    await expect(
      resolvePayment(ctx, lost.attempt.id, { paid: true, reference: " " }),
    ).rejects.toThrow("A reference is needed");
    const paid = await resolvePayment(ctx, lost.attempt.id, { paid: true, reference: "pi_found" });
    expect(paid.attempt.state).toBe("recorded");
    expect((await getOrder(ctx, sale.id)).payments[0]).toMatchObject({
      amount: 500,
      provider: { id: "stripe", ref: "pi_found" },
    });

    answers.start.push({ state: "unknown" });
    const second = await startPayment(ctx, driver, staffId, sale.id, reader);
    expect((await resolvePayment(ctx, second.attempt.id, { paid: false })).attempt.state).toBe(
      "abandoned",
    );
    expect(await openAttempts(ctx.db, sale.id)).toEqual([]);
    // Settled attempts answer from their record.
    expect((await checkPayment(ctx, driver, second.attempt.id)).attempt.state).toBe("abandoned");
  });
});
