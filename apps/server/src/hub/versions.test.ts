import { createHubClient } from "@openkedai/api-client";
import { type AnyEvent, type OrderEvent, replayOrder, sen } from "@openkedai/core";
import { createEventFactory } from "@openkedai/events";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, eventually, newDevice, startHub } from "./hub.testkit";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

const shop = { tenantId: "shop-a", outletId: "kl1" };

/** A hub with the counter's shop on it, and a waiter's phone paired and in step. */
async function pairedShop() {
  const h = await startHub();
  hubs.push(h);
  const counter = await newDevice({ shop });
  devices.push(counter);
  const client = createHubClient({ baseUrl: h.url });
  const credentials = await client.claim(await counter.claimRequest());
  counter.connect(h.url, credentials);
  await counter.engine.settled();
  const pairing = await createHubClient({
    baseUrl: h.url,
    token: credentials.deviceToken,
  }).createPairingCode();
  const phone = await newDevice();
  devices.push(phone);
  phone.connect(h.url, await client.pair({ code: pairing.code, deviceName: "Waiter phone" }));
  return { h, counter, phone };
}

/**
 * A sale as a newer release would write it: a payload field this release doesn't know, and an
 * event type it doesn't know.
 */
async function newerSale(counter: Device, orderId: string): Promise<AnyEvent[]> {
  const { tenantId, outletId, deviceId } = counter.identity;
  let seq = await counter.open.events.lastDeviceSeq(deviceId);
  const create = createEventFactory({ tenantId, outletId, deviceId, nextDeviceSeq: () => ++seq });
  const meta = { staffId: "staff-1", orderId };
  const opened = create(
    "order.opened",
    {
      channel: "takeaway",
      pricing: "inclusive",
      serviceChargeBasisPoints: 0,
      serviceChargeBase: "before_tax",
    },
    meta,
  );
  const paid = create(
    "order.payment_recorded",
    { paymentId: `${orderId}-p`, method: "cash", amount: sen(1290), rounding: sen(0) },
    meta,
  );
  const closed = create("order.closed", { receiptNumber: `KL1-T1-${orderId}` }, meta);
  const tip = { ...closed, id: create("order.closed", { receiptNumber: "x" }, meta).id };
  return [
    { ...opened, payload: { ...opened.payload, guests: { adults: 2, children: 1 } } },
    paid,
    closed,
    { ...tip, type: "order.tip_added", payload: { amount: 300 } } as unknown as AnyEvent,
  ] as AnyEvent[];
}

describe("events across versions (ADR 0030)", () => {
  it("passes a newer device's events through an older hub to an older device, whole", {
    timeout: 20_000,
  }, async () => {
    const { h, counter, phone } = await pairedShop();
    const events = await newerSale(counter, "o2");
    await counter.open.events.append(events);
    counter.engine.kick();

    // The hub kept all four, and the phone got them, as they were written.
    await eventually(async () => (await phone.orderEventCount("o2")) === 4, 10_000);
    expect(await counter.engine.pendingCount()).toBe(0);
    const onPhone = await phone.open.events.forOrder("o2");
    expect(onPhone.find((event) => event.type === "order.opened")?.payload).toMatchObject({
      guests: { adults: 2, children: 1 },
    });
    expect(onPhone.map((event) => event.type)).toContain("order.tip_added");

    // Each side still works out the sale, skipping what it can't apply.
    for (const stored of [
      onPhone,
      await h.tenants.get(shop.tenantId).then((t) => t?.events.forOrder("o2")),
    ]) {
      const order = replayOrder((stored ?? []) as OrderEvent[]);
      expect(order).toMatchObject({ status: "closed", conflicts: [] });
      expect(order?.payments.map((payment) => payment.amount)).toEqual([1290]);
    }
  });
});
