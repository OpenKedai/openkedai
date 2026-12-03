import { createHubClient, HubError } from "@openkedai/api-client";
import {
  definePlugin,
  type PaymentOutcome,
  type PaymentRequest,
  PLUGIN_API_VERSION,
} from "@openkedai/plugin-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { tempDir } from "../plugins/kernel.testkit";
import { newDevice, startHub } from "./hub.testkit";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

/** A payment plugin whose answers each test scripts, recording every call. */
function fakePay() {
  const calls: { kind: string; request: PaymentRequest }[] = [];
  let next: Partial<Record<"start" | "status" | "cancel", () => unknown>> = {};
  const answer = (kind: "start" | "status" | "cancel") => async (request: PaymentRequest) => {
    calls.push({ kind, request });
    const scripted = next[kind];
    if (scripted) return scripted();
    return kind === "cancel"
      ? { state: "cancelled" }
      : { state: "pending", ref: "fp_1", display: { qr: "00020101...", expiresAt: "x" } };
  };
  const plugin = definePlugin({
    id: "fakepay",
    name: "Fake pay",
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    contributes: {
      tenders: [
        { id: "reader", name: "Card reader", method: "card", integrated: true },
        { id: "manual", name: "Typed in", method: "card" },
      ],
    },
    setup(api) {
      api.payments({
        start: answer("start") as never,
        status: answer("status") as never,
        cancel: answer("cancel") as never,
      });
    },
  });
  return {
    plugin,
    calls,
    script(answers: typeof next) {
      next = answers;
    },
  };
}

/** A plugin that says its tender is integrated but has no payment provider. */
const pretender = definePlugin({
  id: "pretender",
  name: "Pretender",
  version: "1.0.0",
  apiVersion: PLUGIN_API_VERSION,
  contributes: { tenders: [{ id: "x", name: "X", method: "qr", integrated: true }] },
});

async function shopWithPayments(paymentTimeoutMs?: number) {
  const fake = fakePay();
  const hub = await startHub(
    tempDir(),
    0,
    [fake.plugin, pretender],
    undefined,
    paymentTimeoutMs === undefined ? {} : { paymentTimeoutMs },
  );
  cleanup.push(() => hub.app.close());
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  cleanup.push(() => counter.close());
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  const client = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  const other = createHubClient({
    baseUrl: hub.url,
    token: (
      await createHubClient({ baseUrl: hub.url }).pair({
        code: (await client.createPairingCode()).code,
        deviceName: "Waiter",
      })
    ).deviceToken,
  });
  return { hub, fake, client, other };
}

const start = (attemptId: string, amount = 1870) => ({
  attemptId,
  tenderId: "fakepay:reader",
  orderId: "o1",
  amount,
});

describe("integrated payments through the hub (ADR 0027)", () => {
  it("starts once, then asks how it stands, and answers a repeated start from its record", async () => {
    const { fake, client } = await shopWithPayments();
    expect((await client.extras()).tenders.map((t) => [t.id, t.integrated ?? false])).toEqual([
      ["fakepay:reader", true],
      ["fakepay:manual", false],
      // A plugin without a payment provider can't take payments itself.
      ["pretender:x", false],
    ]);

    const started = await client.startPayment(start("a1"));
    expect(started).toEqual({
      attemptId: "a1",
      state: "pending",
      outcome: { state: "pending", ref: "fp_1", display: { qr: "00020101...", expiresAt: "x" } },
    });
    expect(fake.calls[0]?.request).toEqual({
      attemptId: "a1",
      tenderId: "reader",
      orderId: "o1",
      amount: 1870,
      currency: "MYR",
    });

    fake.script({ status: () => ({ state: "pending" }) });
    // A provider shows its QR only in its answer to the start; the hub keeps it, so a checkout
    // that only asks how the payment stands (opened again, or after a restart) still shows it.
    expect(await client.paymentStatus("a1")).toEqual({
      attemptId: "a1",
      state: "pending",
      outcome: { state: "pending", display: { qr: "00020101...", expiresAt: "x" } },
    });
    // The provider's id from the start is passed back on every later call.
    expect(fake.calls[1]?.request.ref).toBe("fp_1");
    fake.script({ status: () => ({ state: "unknown", reason: "Slow" }) });
    await client.paymentStatus("a1");
    fake.script({ status: () => ({ state: "pending" }) });
    expect((await client.paymentStatus("a1")).outcome).toMatchObject({
      display: { qr: "00020101..." },
    });

    const approved: PaymentOutcome = {
      state: "approved",
      amount: 1870,
      ref: "fp_1",
      authCode: "A1",
      cardBrand: "visa",
      last4: "4242",
    };
    fake.script({ status: () => approved });
    expect(await client.paymentStatus("a1")).toEqual({
      attemptId: "a1",
      state: "approved",
      outcome: approved,
    });
    // Asked again, the hub answers from its record: the provider isn't asked to start again.
    const calls = fake.calls.length;
    expect(await client.startPayment(start("a1"))).toMatchObject({ state: "approved" });
    expect(await client.paymentStatus("a1")).toMatchObject({ outcome: approved });
    expect(await client.cancelPayment("a1")).toMatchObject({ state: "approved" });
    expect(fake.calls.length).toBe(calls);
    expect(fake.calls.filter((call) => call.kind === "start")).toHaveLength(1);
  });

  it("says unknown when the provider fails, is slow or answers nonsense, and keeps asking", async () => {
    const { fake, client } = await shopWithPayments(200);
    fake.script({
      start: () => {
        throw new Error("Network is down");
      },
    });
    expect(await client.startPayment(start("a2"))).toEqual({
      attemptId: "a2",
      state: "pending",
      outcome: { state: "unknown", reason: "Network is down" },
    });
    fake.script({ status: () => new Promise((resolve) => setTimeout(resolve, 2000)) });
    expect((await client.paymentStatus("a2")).outcome).toEqual({
      state: "unknown",
      reason: "The provider didn't answer",
    });
    fake.script({ status: () => ({ state: "approved", amount: 18.7 }) });
    expect((await client.paymentStatus("a2")).outcome).toEqual({
      state: "unknown",
      reason: "The provider's answer was malformed",
    });
    fake.script({ status: () => ({ state: "declined", reason: "Do not honour" }) });
    expect(await client.paymentStatus("a2")).toEqual({
      attemptId: "a2",
      state: "declined",
      outcome: { state: "declined", reason: "Do not honour" },
    });
    // Settled: the hub doesn't ask again.
    const calls = fake.calls.length;
    await client.paymentStatus("a2");
    expect(fake.calls.length).toBe(calls);
  });

  it("cancels a waiting payment", async () => {
    const { client } = await shopWithPayments();
    await client.startPayment(start("a3"));
    expect(await client.cancelPayment("a3")).toEqual({
      attemptId: "a3",
      state: "cancelled",
      outcome: { state: "cancelled" },
    });
  });

  it("refuses unknown or manual payment types, and another device's attempts", async () => {
    const { client, other } = await shopWithPayments();
    const refused = async (promise: Promise<unknown>) => {
      const error = await promise.catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(HubError);
      return (error as HubError).message;
    };
    expect(await refused(client.startPayment({ ...start("a4"), tenderId: "fakepay:manual" }))).toBe(
      "That payment type isn't available on this hub",
    );
    expect(await refused(client.startPayment({ ...start("a4"), tenderId: "pretender:x" }))).toBe(
      "That payment type isn't available on this hub",
    );
    await client.startPayment(start("a5"));
    expect(await refused(other.paymentStatus("a5"))).toBe(
      "This hub has no such payment from this device",
    );
    expect(await refused(other.cancelPayment("a5"))).toBe(
      "This hub has no such payment from this device",
    );
    expect(await refused(other.startPayment(start("a5")))).toBe(
      "This hub has no such payment from this device",
    );
    expect(await refused(client.paymentStatus("nope"))).toBe(
      "This hub has no such payment from this device",
    );
  });
});
