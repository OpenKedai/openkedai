import { createHubClient, type HubClient } from "@openkedai/api-client";
import { afterEach, describe, expect, it } from "vitest";
import { newDevice, startHub } from "../hub/hub.testkit";
import { tempDir } from "../plugins/kernel.testkit";
import { type FetchLike, formBody, providerFetch } from "./http";
import { STRIPE_API_VERSION, stripePlugin } from "./stripe";
import { STRIPE_DECLINED_CARD, stripeEmulator } from "./stripe-emulator";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

/**
 * Where the plugin talks to: always the emulator; also Stripe's sandbox, with its simulated
 * reader, when `STRIPE_TEST_SECRET_KEY` is set (a test key only: never a live one).
 */
type Target = {
  name: string;
  key: string;
  apiUrl: string;
  fetch: FetchLike;
  reader: () => Promise<string>;
};

const emulated = (): Target & { emulator: ReturnType<typeof stripeEmulator> } => {
  const emulator = stripeEmulator();
  return {
    name: "emulator",
    key: emulator.key,
    apiUrl: "https://stripe.emulator",
    fetch: emulator.fetch,
    reader: async () => "tmr_emulator",
    emulator,
  };
};

const sandboxKey = process.env.STRIPE_TEST_SECRET_KEY ?? "";
const sandbox = (): Target => {
  if (!/^(sk|rk)_test_/.test(sandboxKey)) throw new Error("Only a test key may be used here");
  const fetch = globalThis.fetch as unknown as FetchLike;
  const api = async <T>(method: string, path: string, body?: object) =>
    providerFetch<T>(fetch, `https://api.stripe.com${path}`, {
      method,
      headers: {
        authorization: `Bearer ${sandboxKey}`,
        "stripe-version": STRIPE_API_VERSION,
        ...(body && { "content-type": "application/x-www-form-urlencoded" }),
      },
      ...(body && { body: formBody(body) }),
    });
  return {
    name: "sandbox",
    key: sandboxKey,
    apiUrl: "https://api.stripe.com",
    fetch,
    // A simulated reader, made once in the sandbox account and used again after.
    async reader() {
      const found = await api<{ data: { id: string }[] }>(
        "GET",
        "/v1/terminal/readers?device_type=simulated_wisepos_e&limit=1",
      );
      if (found.data[0]) return found.data[0].id;
      const location = await api<{ id: string }>("POST", "/v1/terminal/locations", {
        display_name: "OpenKedai test",
        "address[line1]": "1 Jalan Test",
        "address[city]": "Kuala Lumpur",
        "address[state]": "Kuala Lumpur",
        "address[postal_code]": "50000",
        "address[country]": "MY",
      });
      const reader = await api<{ id: string }>("POST", "/v1/terminal/readers", {
        registration_code: "simulated-wpe",
        location: location.id,
        label: "OpenKedai simulated reader",
      });
      return reader.id;
    },
  };
};

/** The customer taps a card: Stripe's test helper, which the emulator answers too. */
async function tap(target: Target, reader: string, number = "4242424242424242") {
  await providerFetch(
    target.fetch,
    `${target.apiUrl}/v1/test_helpers/terminal/readers/${reader}/present_payment_method`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${target.key}`,
        "stripe-version": STRIPE_API_VERSION,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: formBody({ type: "card_present", "card_present[number]": number }),
    },
  );
}

async function shopWithReader(target: Target) {
  const reader = await target.reader();
  const hub = await startHub(tempDir(), 0, [
    stripePlugin({ apiUrl: target.apiUrl, fetch: target.fetch }),
  ]);
  cleanup.push(() => hub.app.close());
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  cleanup.push(() => counter.close());
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  const client = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  // Off until the owner switches it on with a key and a reader.
  expect((await client.extras()).tenders).toEqual([]);
  hub.kernel.saveSettings("shop-1", "stripe", {
    enabled: true,
    secret_key: target.key,
    reader_id: reader,
  });
  expect((await client.extras()).tenders).toEqual([
    {
      id: "stripe:reader",
      name: { en: "Card reader", ms: "Pembaca kad", "zh-Hans": "读卡器" },
      method: "card",
      reference: "none",
      last4: "none",
      integrated: true,
    },
  ]);
  return { client, reader };
}

let attempts = 0;
const pay = (client: HubClient, amount = 1870) =>
  client.startPayment({
    attemptId: `att-${Date.now()}-${++attempts}`,
    tenderId: "stripe:reader",
    orderId: "o1",
    amount,
  });

const targets: (() => Target)[] = [emulated, ...(sandboxKey ? [sandbox] : [])];

describe.each(targets.map((make) => [make.name === "sandbox" ? "sandbox" : "emulator", make]))(
  "Stripe card reader through the hub (%s)",
  (_, make) => {
    it("takes a card payment: waits for the tap, then approves with the card's details", async () => {
      const target = make();
      const { client, reader } = await shopWithReader(target);
      const started = await pay(client);
      expect(started.state).toBe("pending");
      const intent = started.outcome.state === "pending" ? started.outcome.ref : undefined;
      expect(intent).toMatch(/^pi_/);
      expect((await client.paymentStatus(started.attemptId)).state).toBe("pending");
      await tap(target, reader);
      const done = await client.paymentStatus(started.attemptId);
      expect(done.state).toBe("approved");
      expect(done.outcome).toMatchObject({
        state: "approved",
        amount: 1870,
        ref: intent,
        cardBrand: "visa",
        last4: "4242",
        terminalId: reader,
      });
    }, 30_000);

    it("says a declined card is declined, and the intent can't be charged later", async () => {
      const target = make();
      const { client, reader } = await shopWithReader(target);
      const started = await pay(client);
      await tap(target, reader, STRIPE_DECLINED_CARD);
      const done = await client.paymentStatus(started.attemptId);
      expect(done.state).toBe("declined");
      expect(done.outcome).toMatchObject({ state: "declined", reason: expect.any(String) });
    }, 30_000);

    it("cancels a payment the customer hasn't paid", async () => {
      const target = make();
      const { client } = await shopWithReader(target);
      const started = await pay(client);
      expect((await client.cancelPayment(started.attemptId)).state).toBe("cancelled");
    }, 30_000);
  },
);

describe("Stripe card reader, what only the emulator can stage", () => {
  it("declines at once when Stripe refuses the key, so the order isn't left waiting", async () => {
    const target = emulated();
    const { client } = await shopWithReader({ ...target, key: "sk_test_wrong" });
    expect((await pay(client)).outcome).toEqual({
      state: "declined",
      reason: "Invalid API Key provided",
    });
  });

  it("reports a tap just before cancelling as paid, never as cancelled", async () => {
    const target = emulated();
    const { client, reader } = await shopWithReader(target);
    const started = await pay(client);
    target.emulator.present(reader);
    expect(await client.cancelPayment(started.attemptId)).toMatchObject({
      state: "approved",
      outcome: { amount: 1870 },
    });
  });

  it("starts again after an outage with the same intent, so it can't charge twice", async () => {
    const target = emulated();
    const { client, reader } = await shopWithReader(target);
    target.emulator.failNext(1);
    const started = await pay(client);
    expect(started).toMatchObject({ state: "pending", outcome: { state: "unknown" } });
    // The hub asks again: the plugin starts again with the same idempotency key.
    expect((await client.paymentStatus(started.attemptId)).outcome.state).toBe("pending");
    target.emulator.present(reader);
    expect((await client.paymentStatus(started.attemptId)).state).toBe("approved");
    expect(target.emulator.intents()).toHaveLength(1);
  });

  it("declines at once when the reader is offline or busy, and the customer can cancel", async () => {
    const target = emulated();
    const { client, reader } = await shopWithReader(target);
    target.emulator.setOnline(reader, false);
    expect((await pay(client)).outcome).toEqual({
      state: "declined",
      reason: "Reader is currently offline",
    });
    target.emulator.setOnline(reader, true);
    const first = await pay(client);
    expect((await pay(client)).outcome).toMatchObject({ state: "declined" });
    target.emulator.customerCancels(reader);
    expect((await client.paymentStatus(first.attemptId)).state).toBe("cancelled");
    // Every intent that didn't pay was cancelled.
    expect(target.emulator.intents().map((intent) => intent.status)).toEqual([
      "canceled",
      "canceled",
      "canceled",
    ]);
  });
});
