import { createHubClient } from "@openkedai/api-client";
import { afterEach, describe, expect, it } from "vitest";
import { newDevice, startHub } from "../hub/hub.testkit";
import { tempDir } from "../plugins/kernel.testkit";
import { hitpayPlugin } from "./hitpay";
import { hitpayEmulator } from "./hitpay-emulator";
import type { FetchLike } from "./http";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

async function shop(
  plugin: ReturnType<typeof hitpayPlugin>,
  apiKey: string,
  mode = "live",
  terminalId?: string,
) {
  const hub = await startHub(tempDir(), 0, [plugin]);
  cleanup.push(() => hub.app.close());
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  cleanup.push(() => counter.close());
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  const client = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  expect((await client.extras()).tenders).toEqual([]);
  hub.kernel.saveSettings("shop-1", "hitpay", {
    enabled: true,
    api_key: apiKey,
    mode,
    ...(terminalId && { terminal_id: terminalId }),
  });
  expect((await client.extras()).tenders.map((t) => [t.id, t.method, t.integrated])).toEqual([
    ["hitpay:duitnow", "qr", true],
    ...(terminalId ? [["hitpay:terminal", "card", true]] : []),
  ]);
  return client;
}

let attempts = 0;
const start = (amount = 1870, tenderId = "hitpay:duitnow") => ({
  attemptId: `att-${Date.now()}-${++attempts}`,
  tenderId,
  orderId: "order-ab12",
  amount,
});

async function emulated() {
  const emulator = hitpayEmulator();
  const client = await shop(
    hitpayPlugin({ apiUrl: "https://hitpay.emulator", fetch: emulator.fetch }),
    emulator.key,
  );
  return { emulator, client };
}

describe("HitPay DuitNow QR through the hub (emulator)", () => {
  it("shows a QR for the exact amount, then approves once the customer pays", async () => {
    const { emulator, client } = await emulated();
    const started = await client.startPayment(start(1870));
    expect(started.state).toBe("pending");
    expect(started.outcome).toMatchObject({
      state: "pending",
      display: { qr: expect.stringContaining("DUITNOW"), expiresAt: expect.any(String) },
    });
    const [request] = emulator.requests();
    expect(request).toMatchObject({
      amount: "18.70",
      currency: "myr",
      payment_methods: ["duitnow"],
      reference_number: started.attemptId,
    });
    expect((await client.paymentStatus(started.attemptId)).state).toBe("pending");
    emulator.pay(request?.id as string);
    expect(await client.paymentStatus(started.attemptId)).toEqual({
      attemptId: started.attemptId,
      state: "approved",
      outcome: { state: "approved", amount: 1870, ref: request?.id },
    });
  });

  it("says a failed or expired QR is declined, and cancels an unpaid one", async () => {
    const { emulator, client } = await emulated();
    const failed = await client.startPayment(start());
    emulator.fail(emulator.requests()[0]?.id as string);
    expect((await client.paymentStatus(failed.attemptId)).outcome).toEqual({
      state: "declined",
      reason: "The payment failed",
    });
    const expired = await client.startPayment(start());
    emulator.expire(emulator.requests()[1]?.id as string);
    expect((await client.paymentStatus(expired.attemptId)).outcome).toEqual({
      state: "declined",
      reason: "The QR code expired",
    });
    const waiting = await client.startPayment(start());
    expect((await client.cancelPayment(waiting.attemptId)).state).toBe("cancelled");
    expect(emulator.deleted()).toEqual([emulator.requests()[2]?.id]);
  });

  it("reports a QR paid just before cancelling as paid", async () => {
    const { emulator, client } = await emulated();
    const started = await client.startPayment(start());
    emulator.pay(emulator.requests()[0]?.id as string);
    expect(await client.cancelPayment(started.attemptId)).toMatchObject({ state: "approved" });
  });

  it("declines at once when HitPay refuses the request, so the order isn't left waiting", async () => {
    const emulator = hitpayEmulator();
    const client = await shop(
      hitpayPlugin({ apiUrl: "https://hitpay.emulator", fetch: emulator.fetch }),
      "wrong-key",
    );
    expect((await client.startPayment(start())).outcome).toEqual({
      state: "declined",
      reason: "Unauthenticated.",
    });
  });

  it("counts a payment that succeeded before HitPay completed the request, even on cancel", async () => {
    const { emulator, client } = await emulated();
    const seen = await client.startPayment(start(1500));
    emulator.paidNotCompleted(emulator.requests()[0]?.id as string);
    expect(await client.paymentStatus(seen.attemptId)).toMatchObject({
      state: "approved",
      outcome: { amount: 1500 },
    });
    const cancelled = await client.startPayment(start(1600));
    emulator.paidNotCompleted(emulator.requests()[1]?.id as string);
    expect(await client.cancelPayment(cancelled.attemptId)).toMatchObject({
      state: "approved",
      outcome: { amount: 1600 },
    });
    expect(emulator.requests()[1]?.status).toBe("pending");
  });

  it("makes a new QR when the first start was lost in an outage", async () => {
    const { emulator, client } = await emulated();
    emulator.failNext(1);
    const started = await client.startPayment(start());
    expect(started.outcome).toEqual({ state: "unknown", reason: "Service unavailable" });
    const again = await client.paymentStatus(started.attemptId);
    expect(again.outcome).toMatchObject({ state: "pending", display: { qr: expect.any(String) } });
    expect(emulator.requests()).toHaveLength(1);
  });
});

describe("HitPay card terminal through the hub (emulator)", () => {
  async function withTerminal() {
    const emulator = hitpayEmulator();
    const client = await shop(
      hitpayPlugin({ apiUrl: "https://hitpay.emulator", fetch: emulator.fetch }),
      emulator.key,
      "live",
      "tmr_hitpay_emulator",
    );
    return { emulator, client };
  }

  it("wakes the terminal with the amount, then approves once the customer taps", async () => {
    const { emulator, client } = await withTerminal();
    const started = await client.startPayment(start(2500, "hitpay:terminal"));
    expect(started.outcome).toEqual({ state: "pending", ref: expect.any(String) });
    expect(emulator.requests()[0]).toMatchObject({
      amount: "25.00",
      payment_methods: ["wifi_card_reader"],
    });
    expect(emulator.tap("tmr_hitpay_emulator")).toBe(true);
    expect(await client.paymentStatus(started.attemptId)).toMatchObject({
      state: "approved",
      outcome: { amount: 2500 },
    });
  });

  it("clears the terminal on cancel, and declines a terminal HitPay doesn't know", async () => {
    const { emulator, client } = await withTerminal();
    const started = await client.startPayment(start(2500, "hitpay:terminal"));
    expect((await client.cancelPayment(started.attemptId)).state).toBe("cancelled");
    expect(emulator.cancelledOnTerminal).toEqual(["tmr_hitpay_emulator"]);
    expect(emulator.tap("tmr_hitpay_emulator")).toBe(false);

    const other = hitpayEmulator({ terminals: [] });
    const unknown = await shop(
      hitpayPlugin({ apiUrl: "https://hitpay.emulator", fetch: other.fetch }),
      other.key,
      "live",
      "tmr_hitpay_emulator",
    );
    expect((await unknown.startPayment(start(2500, "hitpay:terminal"))).outcome).toEqual({
      state: "declined",
      reason: expect.stringContaining("This terminal is not connected to your business"),
    });
  });
});

const sandboxKey = process.env.HITPAY_SANDBOX_API_KEY ?? "";

/**
 * The customer answers HitPay's sandbox QR: in the sandbox the QR is a link to a mock payment
 * page, whose Pay or Cancel button a phone would press. Loads it with its cookies and submits
 * the chosen form.
 */
async function customerAnswers(qr: string, answer: "success" | "failure") {
  const page = await fetch(qr);
  const cookie = page.headers
    .getSetCookie()
    .map((header) => header.split(";")[0])
    .join("; ");
  const html = await page.text();
  const form = new RegExp(
    `<form action="([^"]+)"[^>]*>(?:(?!</form>).)*name="_token" value="([^"]+)"(?:(?!</form>).)*name="action" value="${answer}"`,
    "s",
  ).exec(html);
  if (!form) throw new Error("No mock payment form on the sandbox page");
  const action = (form[1] as string).replaceAll("&amp;", "&");
  const sent = await fetch(action, {
    method: "POST",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _token: form[2] as string, action: answer }).toString(),
    redirect: "manual",
  });
  if (sent.status >= 400) throw new Error(`The mock payment page answered ${sent.status}`);
}

/** Waits until HitPay itself shows the customer's payment on the request, as a bank app would. */
async function seenByHitPay(requestId: string, payment: "succeeded" | "failed") {
  for (let tries = 0; tries < 20; tries += 1) {
    const response = await fetch(
      `https://api.sandbox.hit-pay.com/v1/payment-requests/${requestId}`,
      {
        headers: {
          "x-business-api-key": sandboxKey,
          "x-requested-with": "XMLHttpRequest",
          accept: "application/json",
        },
      },
    );
    const body = (await response.json()) as { payments?: { status?: string }[] };
    if (body.payments?.some((entry) => entry.status === payment)) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`HitPay never showed the ${payment} payment on ${requestId}`);
}

/** The customer answers the QR, and HitPay has taken note. */
async function customerPays(
  outcome: { state: string; ref?: string; display?: { qr?: string } },
  answer: "success" | "failure",
) {
  if (outcome.state !== "pending" || !outcome.display?.qr || !outcome.ref) {
    throw new Error(`No QR: ${JSON.stringify(outcome)}`);
  }
  await customerAnswers(outcome.display.qr, answer);
  await seenByHitPay(outcome.ref, answer === "success" ? "succeeded" : "failed");
}

/**
 * HitPay's sandbox, on a Singapore sandbox account (HitPay's guide asks for one): DuitNow in
 * MYR works there, with QR codes that link to a mock payment page.
 */
/**
 * Asks again while the answer is `unknown`, as the POS does: HitPay's sandbox sometimes takes
 * longer than the hub waits.
 */
async function answered<T extends { outcome: { state: string } }>(ask: () => Promise<T>) {
  let reply = await ask();
  for (let tries = 1; reply.outcome.state === "unknown" && tries < 5; tries += 1) {
    reply = await ask();
  }
  return reply;
}

describe.runIf(sandboxKey)("HitPay DuitNow QR through the hub (sandbox)", () => {
  const sandbox = () =>
    shop(hitpayPlugin({ fetch: globalThis.fetch as unknown as FetchLike }), sandboxKey, "sandbox");
  it("shows a QR, and approves once the customer pays it", async () => {
    const client = await sandbox();
    const started = await answered(() => client.startPayment(start(150)));
    expect((await answered(() => client.paymentStatus(started.attemptId))).state).toBe("pending");
    await customerPays(started.outcome, "success");
    const done = await answered(() => client.paymentStatus(started.attemptId));
    expect(done).toMatchObject({ state: "approved", outcome: { amount: 150 } });
  }, 120_000);

  it("records nothing when the customer's payment fails", async () => {
    const client = await sandbox();
    const started = await answered(() => client.startPayment(start(120)));
    await customerPays(started.outcome, "failure");
    const done = await answered(() => client.paymentStatus(started.attemptId));
    expect(["pending", "declined"]).toContain(done.state);
    expect(done.state).not.toBe("approved");
    // However HitPay leaves a failed QR, cancelling it ends the attempt without money.
    if (done.state === "pending") {
      expect((await answered(() => client.cancelPayment(started.attemptId))).state).toBe(
        "cancelled",
      );
    }
  }, 120_000);

  it("asks HitPay for a terminal payment, and declines it clearly when no terminal is connected", async () => {
    const client = await shop(
      hitpayPlugin({ fetch: globalThis.fetch as unknown as FetchLike }),
      sandboxKey,
      "sandbox",
      "tmr_not_connected",
    );
    expect(
      (await answered(() => client.startPayment(start(100, "hitpay:terminal")))).outcome,
    ).toEqual({
      state: "declined",
      reason: expect.stringContaining("This terminal is not connected to your business"),
    });
  }, 120_000);

  it("cancels an unpaid QR, and reports one paid just before cancelling as paid", async () => {
    const client = await sandbox();
    const unpaid = await answered(() => client.startPayment(start(110)));
    expect((await answered(() => client.cancelPayment(unpaid.attemptId))).state).toBe("cancelled");
    const paid = await answered(() => client.startPayment(start(130)));
    await customerPays(paid.outcome, "success");
    expect(await answered(() => client.cancelPayment(paid.attemptId))).toMatchObject({
      state: "approved",
      outcome: { amount: 130 },
    });
  }, 120_000);
});
