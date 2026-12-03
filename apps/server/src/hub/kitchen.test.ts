import { createHubClient, KitchenScreen, type KitchenStorage } from "@openkedai/api-client";
import {
  type Event,
  type EventPayloads,
  type OrderEvent,
  type OrderEventType,
  replayOrder,
  sen,
} from "@openkedai/core";
import { saveCategory, saveProduct, saveStation } from "@openkedai/db";
import { createEventFactory } from "@openkedai/events";
import { afterEach, expect, it } from "vitest";
import { tempDir } from "../plugins/kernel.testkit";
import { type Device, eventually, newDevice, startHub } from "./hub.testkit";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const shop = { tenantId: "shop-1", outletId: "outlet-1" };

/** Records order events on a device, as its POS would, and wakes its sync. */
async function record<T extends OrderEventType>(
  device: Device,
  orderId: string,
  type: T,
  payload: EventPayloads[T],
  at?: Date,
) {
  const { tenantId, outletId, deviceId } = device.identity;
  let seq = await device.open.events.lastDeviceSeq(deviceId);
  const create = createEventFactory({
    tenantId,
    outletId,
    deviceId,
    nextDeviceSeq: () => ++seq,
    ...(at && { now: () => at }),
  });
  await device.open.events.append([
    create(type, payload, { staffId: "staff-1", orderId }) as Event,
  ]);
  device.engine.kick();
}

const item = (lineId: string, productId: string, name: string) => ({
  lineId,
  productId,
  name,
  unitPrice: sen(500),
  quantity: 1,
  modifiers: [],
  tax: { code: "SR6", kind: "standard" as const, rateBasisPoints: 600 },
  serviceCharge: true,
});

/** A browser's localStorage, kept across "reloads" of the screen. */
function memoryStorage(): KitchenStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** A shop on a hub: the counter set up the menu and two stations, a waiter phone joined. */
async function kitchenShop(dataDir = tempDir()) {
  const hub = await startHub(dataDir);
  const counter = await newDevice({ shop });
  const waiter = await newDevice();
  cleanup.push(
    () => counter.close(),
    () => waiter.close(),
  );
  const drinks = await saveCategory(counter.open.db, shop, { name: "Drinks" });
  const teh = await saveProduct(counter.open.db, shop, {
    categoryId: drinks,
    name: "Teh tarik",
    price: 350,
    taxCode: "SR6",
  });
  const grill = await saveStation(counter.open.db, shop, { name: "Grill", categoryIds: [] });
  await saveStation(counter.open.db, shop, { name: "Bar", categoryIds: [drinks] });
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  counter.connect(hub.url, credentials);
  const office = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  const code = async () => (await office.createPairingCode()).code;
  waiter.connect(
    hub.url,
    await createHubClient({ baseUrl: hub.url }).pair({ code: await code(), deviceName: "Waiter" }),
  );
  return { hub, counter, waiter, office, code, grill, teh };
}

function screenOn(url: string, storage = memoryStorage()) {
  const screen = new KitchenScreen({ baseUrl: url, storage, onChange: () => {} });
  cleanup.push(() => screen.stop());
  return screen;
}

it("shows a waiter's order on the kitchen display within a second, and keeps bumps (M11)", async () => {
  const { hub, waiter, code, grill, teh } = await kitchenShop();
  cleanup.push(() => hub.app.close());
  const storage = memoryStorage();
  const screen = screenOn(hub.url, storage);
  await screen.pair(await code(), "Kitchen display");
  await eventually(() => screen.state.status === "live" && screen.state.feed !== null);
  expect(screen.state.feed?.stations.map((station) => station.name)).toEqual(["Bar", "Grill"]);
  screen.selectStation(grill);
  await eventually(() => screen.state.feed?.station?.id === grill);

  const started = Date.now();
  await record(waiter, "o1", "order.opened", {
    channel: "dine_in",
    tableNumber: "5",
    pricing: "exclusive",
    serviceChargeBasisPoints: 0,
    serviceChargeBase: "before_tax",
  });
  await record(waiter, "o1", "order.item_added", item("l1", "nasi", "Nasi lemak"));
  await record(waiter, "o1", "order.item_added", item("l2", teh, "Teh tarik"));
  await record(waiter, "o1", "order.sent_to_kitchen", { lineIds: ["l1", "l2"] });
  await eventually(() => (screen.state.feed?.tickets.length ?? 0) === 1);
  expect(Date.now() - started).toBeLessThan(1000);
  const [ticket] = screen.state.feed?.tickets ?? [];
  expect(ticket?.tableNumber).toBe("5");
  // The grill takes every category; the bar only drinks.
  expect(ticket?.lines.map((line) => line.name)).toEqual(["Nasi lemak", "Teh tarik"]);

  // Bumped, it moves to the done list at once, and the waiter's phone hears of it.
  if (!ticket) throw new Error("no ticket");
  await screen.bump(ticket);
  expect(screen.state.feed?.tickets).toEqual([]);
  expect(screen.state.feed?.done.map((done) => done.id)).toEqual([ticket.id]);
  await eventually(async () => {
    const order = replayOrder((await waiter.open.events.forOrder("o1")) as OrderEvent[]);
    return order?.lines.every((line) => line.bumped?.[grill]) ?? false;
  });

  // A reload (a new page with the same storage) still shows it done.
  screen.stop();
  const reloaded = screenOn(hub.url, storage);
  reloaded.start();
  await eventually(() => reloaded.state.feed !== null);
  expect(reloaded.state.feed?.station?.id).toBe(grill);
  expect(reloaded.state.feed?.tickets).toEqual([]);
  expect(reloaded.state.feed?.done.map((done) => done.id)).toEqual([ticket.id]);
});

it("clears paid orders where the station asks, and leaves out orders from well before it", async () => {
  const { hub, counter, waiter, code, grill } = await kitchenShop();
  cleanup.push(() => hub.app.close());
  const opened = {
    channel: "dine_in" as const,
    pricing: "exclusive" as const,
    serviceChargeBasisPoints: 0,
    serviceChargeBase: "before_tax" as const,
  };
  const sendOrder = async (orderId: string, minutesAgo = 0) => {
    const at = new Date(Date.now() - minutesAgo * 60_000);
    await record(waiter, orderId, "order.opened", opened, at);
    await record(waiter, orderId, "order.item_added", item("l1", "nasi", "Nasi lemak"), at);
    await record(waiter, orderId, "order.sent_to_kitchen", { lineIds: ["l1"] }, at);
  };
  // The morning's order, long before the stations; one sent just before (a device clock behind
  // the hub's, say) still shows.
  await sendOrder("morning", 60);
  await sendOrder("just-before", 5);
  // A station added now, for a shop where guests pay after eating.
  const pass = await saveStation(counter.open.db, shop, {
    name: "Pass",
    categoryIds: [],
    clearWhenPaid: true,
  });
  counter.engine.kick();
  await counter.engine.settled(); // the new station is on the hub
  await sendOrder("paid");
  await record(waiter, "paid", "order.closed", { receiptNumber: "K1-T2-0001" });

  const screen = screenOn(hub.url);
  await screen.pair(await code(), "Pass screen");
  await eventually(() => screen.state.feed?.stations.some((s) => s.id === pass) ?? false);
  screen.selectStation(pass);
  await eventually(() => screen.state.feed?.station?.id === pass);
  await eventually(() => (screen.state.feed?.done.length ?? 0) === 1);
  expect(screen.state.feed?.tickets.map((ticket) => ticket.orderId)).toEqual(["just-before"]);
  expect(screen.state.feed?.done.map((ticket) => [ticket.orderId, ticket.cleared?.reason])).toEqual(
    [["paid", "paid"]],
  );

  // The grill doesn't clear paid orders: both recent ones are still to cook.
  screen.selectStation(grill);
  await eventually(() => screen.state.feed?.station?.id === grill);
  expect(screen.state.feed?.tickets.map((ticket) => ticket.orderId)).toEqual([
    "just-before",
    "paid",
  ]);
}, 15_000);

it("says when it loses the hub, keeps bumps, and catches up afterwards (M11)", async () => {
  const dataDir = tempDir();
  const first = await kitchenShop(dataDir);
  let hub = first.hub;
  cleanup.push(() => hub.app.close());
  const { waiter, grill } = first;
  const screen = screenOn(hub.url);
  await screen.pair(await first.code(), "Kitchen display");
  screen.selectStation(grill);
  await eventually(() => screen.state.status === "live");

  await record(waiter, "o1", "order.opened", {
    channel: "takeaway",
    pricing: "exclusive",
    serviceChargeBasisPoints: 0,
    serviceChargeBase: "before_tax",
  });
  await record(waiter, "o1", "order.item_added", item("l1", "nasi", "Nasi lemak"));
  await record(waiter, "o1", "order.sent_to_kitchen", { lineIds: ["l1"] });
  await eventually(() => (screen.state.feed?.tickets.length ?? 0) === 1);
  const [ticket] = screen.state.feed?.tickets ?? [];
  if (!ticket) throw new Error("no ticket");

  // The hub goes away: the screen says so, and a bump waits on the screen.
  await hub.app.close();
  await eventually(() => screen.state.status === "offline");
  await screen.bump(ticket);
  expect(screen.state.unsent).toBe(1);
  expect(screen.state.feed?.tickets).toEqual([]);
  // Meanwhile the waiter sends another order; it waits on the phone.
  await record(waiter, "o2", "order.opened", {
    channel: "takeaway",
    pricing: "exclusive",
    serviceChargeBasisPoints: 0,
    serviceChargeBase: "before_tax",
  });
  await record(waiter, "o2", "order.item_added", item("l1", "nasi", "Mee goreng"));
  await record(waiter, "o2", "order.sent_to_kitchen", { lineIds: ["l1"] });

  // The hub is back on the same address: the bump is sent and the new order shows.
  hub = await startHub(dataDir, first.hub.port);
  await eventually(
    () =>
      screen.state.status === "live" &&
      screen.state.unsent === 0 &&
      screen.state.feed?.tickets.map((t) => t.orderId).join() === "o2",
    15_000,
  );
  expect(screen.state.feed?.done.map((done) => done.orderId)).toEqual(["o1"]);
}, 30_000);

it("tells a removed screen, which then needs pairing again", async () => {
  const { hub, office, code } = await kitchenShop();
  cleanup.push(() => hub.app.close());
  const screen = screenOn(hub.url);
  await screen.pair(await code(), "Kitchen display");
  await eventually(() => screen.state.status === "live");
  const { devices } = await office.devices();
  const kds = devices.find((device) => device.name === "Kitchen display");
  if (!kds) throw new Error("no screen");
  await office.removeDevice(kds.id);
  await eventually(() => screen.state.status === "removed");
  // Asking again with the old token is refused.
  const old = await fetch(`${hub.url}/api/kitchen`);
  expect(old.status).toBe(401);
});
