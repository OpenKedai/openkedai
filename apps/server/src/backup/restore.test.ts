import { join } from "node:path";
import { createHubClient } from "@openkedai/api-client";
import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import { eventually, newDevice, startHub } from "../hub/hub.testkit";
import type { Identity } from "./age";
import { ownerKey } from "./backup.testkit";
import { restoreSnapshot, takeSnapshot } from "./index";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

/** Puts a snapshot back with the hub stopped, as the restore guide says (`restore`). */
async function restore(dataDir: string, snapshotDir: string, identity?: Identity) {
  await restoreSnapshot({ snapshotDir, dataDir, identities: identity && [identity] });
}

it("gets back every sale after the hub is restored from an older, encrypted snapshot (M9)", async () => {
  let hub = await startHub();
  const owner = ownerKey();
  const { dataDir, port } = hub;
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  const waiter = await newDevice();
  cleanup.push(
    () => counter.close(),
    () => waiter.close(),
  );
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

  const hubOrders = async () => {
    const client = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
    const page = await client.pullEvents(0, 1000);
    return (page.events as { type: string }[]).filter((e) => e.type === "order.closed").length;
  };
  const synced = async () =>
    (await counter.engine.pendingCount()) === 0 && (await waiter.engine.pendingCount()) === 0;

  // Sales before the snapshot, then the snapshot, then more sales.
  await counter.sell("before-1");
  await waiter.sell("before-2");
  await eventually(async () => (await synced()) && (await hubOrders()) === 2);
  const snapshot = await takeSnapshot(dataDir, {
    at: new Date(),
    serverVersion: "test",
    recipients: [owner.recipient],
  });
  await counter.sell("after-1");
  await counter.sell("after-2");
  await waiter.sell("after-3");
  await eventually(async () => (await synced()) && (await hubOrders()) === 5);
  // The devices have seen everything: the waiter holds the counter's sales and back.
  await eventually(async () => (await waiter.orderEventCount("after-1")) === 3);

  // The hub's disk is lost; it comes back from the snapshot, missing the last three sales.
  await hub.app.close();
  await restore(dataDir, snapshot.dir, owner.identity);
  hub = await startHub(dataDir, port);
  cleanup.push(() => hub.app.close());
  expect(await hubOrders()).toBe(2);

  // The devices notice the hub's log is shorter than what they've seen and send theirs again.
  counter.engine.kick();
  waiter.engine.kick();
  await eventually(async () => (await hubOrders()) === 5, 10_000);
  // Nothing twice, and a sale made now still reaches the other device.
  await waiter.sell("after-restore");
  await eventually(async () => (await counter.orderEventCount("after-restore")) === 3, 10_000);
  expect(await hubOrders()).toBe(6);
}, 20_000);

it("gets back the sales of a device that was away when the hub was restored", async () => {
  // A device that missed the last sales before the hub was lost has seen less of the hub's log
  // than another. Once the other device resends, the hub's log is longer than what the first
  // device has seen, so the length of the log can't tell it that the hub was restored.
  let hub = await startHub();
  const { dataDir, port } = hub;
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  const waiter = await newDevice();
  cleanup.push(
    () => counter.close(),
    () => waiter.close(),
  );
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  counter.connect(hub.url, credentials);
  const pairing = await createHubClient({
    baseUrl: hub.url,
    token: credentials.deviceToken,
  }).createPairingCode();
  const waiterCredentials = await createHubClient({ baseUrl: hub.url }).pair({
    code: pairing.code,
    deviceName: "Waiter",
  });
  waiter.connect(hub.url, waiterCredentials);
  const hubOrders = async () => {
    const client = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
    const page = await client.pullEvents(0, 1000);
    return (page.events as { type: string }[]).filter((e) => e.type === "order.closed").length;
  };

  await counter.sell("before-1");
  await eventually(async () => (await hubOrders()) === 1);
  const snapshot = await takeSnapshot(dataDir, { at: new Date(), serverVersion: "test" });
  await waiter.sell("after-waiter");
  await eventually(async () => (await hubOrders()) === 2);
  await eventually(async () => (await counter.orderEventCount("after-waiter")) === 3);
  // The waiter goes away; the counter sells on.
  await waiter.engine.stop();
  await counter.sell("after-1");
  await counter.sell("after-2");
  await eventually(async () => (await hubOrders()) === 4);

  await hub.app.close();
  await restore(dataDir, snapshot.dir);
  hub = await startHub(dataDir, port);
  cleanup.push(() => hub.app.close());
  expect(await hubOrders()).toBe(1);

  // The counter resends first, then the waiter comes back.
  counter.engine.kick();
  await eventually(async () => (await hubOrders()) === 3, 10_000);
  waiter.connect(hub.url, waiterCredentials);
  await eventually(async () => (await hubOrders()) === 4, 10_000);
  // The waiter also gets the counter's sales it missed while away.
  await eventually(async () => (await waiter.orderEventCount("after-2")) === 3, 10_000);
}, 30_000);

it("gets back the last sales from a hub that lost them in a power cut", async () => {
  // Same log id, shorter log: the hub lost its last writes rather than being put back from a
  // backup. The device sees the log ends before what it has seen, and sends its events again.
  let hub = await startHub();
  const { dataDir, port } = hub;
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  cleanup.push(() => counter.close());
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  counter.connect(hub.url, credentials);
  const client = () => createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  const hubOrders = async () =>
    ((await client().pullEvents(0, 1000)).events as { type: string }[]).filter(
      (e) => e.type === "order.closed",
    ).length;

  await counter.sell("before-1");
  await eventually(async () => (await hubOrders()) === 1);
  const logId = (await client().pullEvents(0, 1)).logId;
  const snapshot = await takeSnapshot(dataDir, { at: new Date(), serverVersion: "test" });
  await counter.sell("after-1");
  await eventually(async () => (await hubOrders()) === 2);
  // The device has read the hub's log back past its sale (the next test cuts before that).
  await counter.engine.settled();

  await hub.app.close();
  await restore(dataDir, snapshot.dir);
  const shop = new Database(join(dataDir, "tenants/shop-1/shop.sqlite"));
  shop.prepare("UPDATE local_settings SET value = ? WHERE key = 'hub.log_id'").run(logId);
  shop.close();
  hub = await startHub(dataDir, port);
  cleanup.push(() => hub.app.close());
  expect(await hubOrders()).toBe(1);
  expect((await client().pullEvents(0, 1)).logId).toBe(logId);

  counter.engine.kick();
  await eventually(async () => (await hubOrders()) === 2, 10_000);
}, 20_000);

it("gets back a sale the hub took just before the power cut, before the device read it back", async () => {
  // The hub answers a push and loses power before the device reads its log again: the device
  // never saw the log reach its sale, but the push's answer said it had.
  let hub = await startHub();
  const { dataDir, port } = hub;
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  cleanup.push(() => counter.close());
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  let cutAfterPush = false;
  let powerCut: Promise<void> | undefined;
  counter.connect(hub.url, credentials, undefined, (api) => ({
    ...api,
    async pushEvents(events) {
      const result = await api.pushEvents(events);
      if (cutAfterPush) {
        cutAfterPush = false;
        powerCut = hub.app.close();
        await powerCut;
      }
      return result;
    },
  }));
  const client = () => createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  const hubOrders = async () =>
    ((await client().pullEvents(0, 1000)).events as { type: string }[]).filter(
      (e) => e.type === "order.closed",
    ).length;

  await counter.sell("before-1");
  await eventually(async () => (await hubOrders()) === 1);
  await counter.engine.settled();
  const logId = (await client().pullEvents(0, 1)).logId;
  const snapshot = await takeSnapshot(dataDir, { at: new Date(), serverVersion: "test" });
  cutAfterPush = true;
  await counter.sell("after-1");
  await eventually(() => powerCut !== undefined);
  await powerCut;

  await restore(dataDir, snapshot.dir);
  const shop = new Database(join(dataDir, "tenants/shop-1/shop.sqlite"));
  shop.prepare("UPDATE local_settings SET value = ? WHERE key = 'hub.log_id'").run(logId);
  shop.close();
  hub = await startHub(dataDir, port);
  cleanup.push(() => hub.app.close());
  expect(await hubOrders()).toBe(1);

  counter.engine.kick();
  await eventually(async () => (await hubOrders()) === 2, 10_000);
  // Sent once: the device then rests, rather than finding the log short again.
  await counter.engine.settled();
  expect(await hubOrders()).toBe(2);
  expect(counter.engine.status().state).toBe("idle");
}, 20_000);
