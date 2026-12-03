import { createHubClient } from "@openkedai/api-client";
import {
  type Event,
  type EventPayloads,
  type OrderEvent,
  type OrderEventType,
  replayOrder,
  sen,
  tableStates,
} from "@openkedai/core";
import { loadFloor, saveTable } from "@openkedai/db";
import { createEventFactory } from "@openkedai/events";
import { afterEach, expect, it } from "vitest";
import { type Device, eventually, newDevice, startHub } from "./hub.testkit";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const shop = { tenantId: "shop-1", outletId: "outlet-1" };

/** Table 5's status as a device sees it, from its own copy of the orders (ADR 0025). */
async function statusOf(device: Device) {
  const { db, events } = device.open;
  const floor = await loadFloor(db, shop);
  const replay = async (ids: string[]) =>
    Promise.all(ids.map(async (id) => replayOrder((await events.forOrder(id)) as OrderEvent[])));
  const open = (await replay(await events.openOrderIds())).filter((order) => order !== null);
  const closed = (await replay(await events.closedOrderIds("2000-01-01T00:00:00Z"))).filter(
    (order) => order !== null,
  );
  return tableStates(floor.tables, open, closed).find((state) => state.table.name === "5")?.status;
}

/** Records order events on a device, as its POS would, and wakes its sync. */
async function record<T extends OrderEventType>(
  device: Device,
  orderId: string,
  type: T,
  payload: EventPayloads[T],
) {
  const { tenantId, outletId, deviceId } = device.identity;
  let seq = await device.open.events.lastDeviceSeq(deviceId);
  const create = createEventFactory({ tenantId, outletId, deviceId, nextDeviceSeq: () => ++seq });
  await device.open.events.append([
    create(type, payload, { staffId: "staff-1", orderId }) as Event,
  ]);
  device.engine.kick();
}

it("shows a table's status change on another device within a second (M10)", async () => {
  const hub = await startHub();
  cleanup.push(() => hub.app.close());
  const counter = await newDevice({ shop });
  const waiter = await newDevice();
  cleanup.push(
    () => counter.close(),
    () => waiter.close(),
  );
  // The counter set up the floor plan before the shop moved to the hub.
  const tableId = await saveTable(counter.open.db, shop, { areaId: null, name: "5" });
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  counter.connect(hub.url, credentials);
  const pairing = await createHubClient({
    baseUrl: hub.url,
    token: credentials.deviceToken,
  }).createPairingCode();
  waiter.connect(
    hub.url,
    await createHubClient({ baseUrl: hub.url }).pair({ code: pairing.code, deviceName: "Waiter" }),
  );
  await eventually(async () => (await statusOf(waiter)) === "free");

  /** Waits until `device` sees `status`, and returns how long that took. */
  const seen = async (device: Device, status: string) => {
    const started = Date.now();
    await eventually(async () => (await statusOf(device)) === status);
    return Date.now() - started;
  };

  // The waiter seats guests at table 5 and takes their order.
  await record(waiter, "o1", "order.opened", {
    channel: "dine_in",
    tableId,
    tableNumber: "5",
    pricing: "exclusive",
    serviceChargeBasisPoints: 1000,
    serviceChargeBase: "before_tax",
  });
  await record(waiter, "o1", "order.item_added", {
    lineId: "l1",
    productId: "nasi-lemak",
    name: "Nasi lemak",
    unitPrice: sen(1290),
    quantity: 1,
    modifiers: [],
    tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
    serviceCharge: true,
  });
  expect(await statusOf(waiter)).toBe("ordering");
  const latencies = [await seen(counter, "ordering")];

  // The counter prints the bill and takes payment; the waiter sees both.
  await record(counter, "o1", "order.bill_printed", {});
  latencies.push(await seen(waiter, "billPrinted"));
  await record(counter, "o1", "order.payment_recorded", {
    paymentId: "p1",
    method: "card",
    amount: sen(1496),
    rounding: sen(0),
  });
  await record(counter, "o1", "order.closed", { receiptNumber: "KL1-T1-0001" });
  latencies.push(await seen(waiter, "paid"));

  // The waiter clears the table; the counter sees it free.
  await record(waiter, "o1", "order.table_released", {});
  latencies.push(await seen(counter, "free"));
  for (const latency of latencies) expect(latency).toBeLessThan(1000);
});
