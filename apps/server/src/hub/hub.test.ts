import { checkCompatible, createHubClient, HubError } from "@openkedai/api-client";
import { definePlugin, PLUGIN_API_VERSION } from "@openkedai/plugin-sdk";
import { gzipJson, HUB_API_VERSION, HUB_FEATURES, HUB_MIN_API_VERSION } from "@openkedai/sync";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, eventually, newDevice, SETUP_CODE, startHub } from "./hub.testkit";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
afterEach(async () => {
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

async function hub(...args: Parameters<typeof startHub>) {
  const started = await startHub(...args);
  hubs.push(started);
  return started;
}
async function device(...args: Parameters<typeof newDevice>) {
  const made = await newDevice(...args);
  devices.push(made);
  return made;
}
const shopA = { tenantId: "shop-a", outletId: "kl1" };

/** A hub with shop A moved onto it from its counter, and a waiter's phone paired. */
async function pairedShop(h: Hub) {
  const counter = await device({ shop: shopA });
  await counter.sell("o1");
  const client = createHubClient({ baseUrl: h.url });
  const counterCredentials = await client.claim(await counter.claimRequest());
  counter.connect(h.url, counterCredentials);
  await counter.engine.settled();

  const pairing = await createHubClient({
    baseUrl: h.url,
    token: counterCredentials.deviceToken,
  }).createPairingCode();
  const phone = await device();
  const phoneCredentials = await client.pair({ code: pairing.code, deviceName: "Waiter phone" });
  phone.connect(h.url, phoneCredentials);
  await eventually(async () => (await phone.orderEventCount("o1")) === 3);
  return { counter, phone, counterCredentials, phoneCredentials, pairing };
}

describe("hub", () => {
  it("describes itself: its API versions and features (ADR 0035)", async () => {
    const h = await hub();
    const info = await createHubClient({ baseUrl: h.url }).info();
    expect(info).toEqual({
      apiVersion: HUB_API_VERSION,
      minApiVersion: HUB_MIN_API_VERSION,
      features: [...HUB_FEATURES],
      serverVersion: "test",
      name: "Test hub",
      claimed: false,
      hubId: expect.any(String),
      sourceUrl: "https://example.com/openkedai",
    });
    expect(() => checkCompatible(info)).not.toThrow();
    const old = await fetch(`${h.url}/api/devices/me`, { headers: { "x-openkedai-api": "0" } });
    expect(old.status).toBe(426);
    expect(await old.json()).toEqual({
      error: "This hub no longer works with this version of the app. Update the app.",
      update: "app",
    });
  });

  it("takes a shop from its first device, then pairs another that gets its catalog and sales", async () => {
    const h = await hub();
    const { counter, phone, counterCredentials, phoneCredentials, pairing } = await pairedShop(h);
    expect(counterCredentials).toMatchObject({
      tenantId: "shop-a",
      outletId: "kl1",
      deviceCode: "T1",
      hubName: "Test hub",
    });
    expect(phoneCredentials).toMatchObject({
      tenantId: "shop-a",
      outletId: "kl1",
      deviceCode: "T2",
    });
    expect(pairing.code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(pairing.addresses.length).toBeGreaterThanOrEqual(0);

    const phoneRows = await (await import("@openkedai/db")).exportCatalogRows(
      phone.open.db,
      "shop-a",
    );
    expect(phoneRows.products.map((p) => p.name)).toEqual(["Nasi lemak"]);
    expect(phoneRows.staff.map((s) => s.name)).toEqual(["Aminah"]);
    expect(phoneRows.devices.map((d) => d.code).sort()).toEqual(["T1", "T2"]);

    // The phone rings up an order; the counter sees it through the live connection.
    await phone.sell("o2");
    await eventually(async () => (await counter.orderEventCount("o2")) === 3);
    expect(counter.engine.status()).toMatchObject({ state: "idle", live: true, rejected: [] });
    expect(await counter.engine.pendingCount()).toBe(0);
    expect(await phone.engine.pendingCount()).toBe(0);
  });

  it("stores a resent batch once, and refuses events it shouldn't take", async () => {
    const h = await hub();
    const { counter, counterCredentials } = await pairedShop(h);
    const client = createHubClient({ baseUrl: h.url, token: counterCredentials.deviceToken });
    const events = await counter.sell("o9");
    await counter.engine.settled();
    expect(await client.pushEvents(events)).toMatchObject({
      inserted: 0,
      duplicates: 3,
      rejected: [],
    });

    const first = events[0];
    if (!first) throw new Error("no event");
    const result = await client.pushEvents([
      { ...first, id: "01JBQ5Z8X9K3M4N5P6Q7R8S001", deviceId: "someone-else" },
      { ...first, id: "01JBQ5Z8X9K3M4N5P6Q7R8S002", tenantId: "shop-b" },
      {
        ...first,
        id: "01JBQ5Z8X9K3M4N5P6Q7R8S003",
        type: "ext.loyalty.points",
        orderId: undefined,
        payload: {},
      } as never,
      { ...first, id: "not-a-ulid" },
    ]);
    expect(result.inserted).toBe(0);
    expect(result.rejected.map((r) => r.reason)).toEqual([
      "The event was written by another device",
      "The event belongs to another shop",
      "Devices can't write plugin events",
      expect.stringMatching(/Invalid event/),
    ]);
    const all = await client.pullEvents(0, 500);
    expect(all.events).toHaveLength(6);
    expect(
      all.events.every(
        (event) => typeof (event as { receivedAt?: string }).receivedAt === "string",
      ),
    ).toBe(true);
    expect((await client.pullEvents(0, 2)).more).toBe(true);
  });

  it("lets a device sell while the hub is down, then catches up after a restart without losing data", async () => {
    const h = await hub();
    const { counter, phone } = await pairedShop(h);
    const { dataDir, port } = h;
    await h.app.close();
    hubs.splice(hubs.indexOf(h), 1);

    await counter.sell("offline-1");
    await counter.sell("offline-2");
    await eventually(() => counter.engine.status().state === "offline");
    expect(await counter.engine.pendingCount()).toBe(6);

    const restarted = await hub(dataDir, port);
    await eventually(async () => (await counter.engine.pendingCount()) === 0);
    await eventually(async () => (await phone.orderEventCount("offline-2")) === 3);
    const everything = await createHubClient({ baseUrl: restarted.url, token: "nope" })
      .pullEvents(0, 10)
      .catch((e: HubError) => e);
    expect(everything).toBeInstanceOf(HubError);
    expect((everything as HubError).kind).toBe("unauthorized");
  });

  it("notices the hub has gone when its live connection drops, without a sale", async () => {
    const h = await hub();
    const { counter } = await pairedShop(h);
    await counter.engine.settled();
    await eventually(() => counter.engine.status().live);
    await h.app.close();
    hubs.splice(hubs.indexOf(h), 1);
    // Nothing sold: only the live connection tells the device, and "Up to date" would be wrong
    // (and the hub follower, which waits for "offline", would never look for the hub).
    await eventually(() => counter.engine.status().state === "offline");
  });

  it("syncs at once when asked while backing off, as when the hub is found back on the network", async () => {
    const h = await hub();
    const { counter, counterCredentials } = await pairedShop(h);
    const { dataDir } = h;
    const port = Number(new URL(h.url).port);
    // A long backoff, so only retryNow() can bring the device back within the test.
    await counter.engine.stop();
    counter.connect(h.url, counterCredentials, () => 60_000);
    await counter.engine.settled();
    await h.app.close();
    hubs.splice(hubs.indexOf(h), 1);
    await counter.sell("while-down");
    await eventually(() => counter.engine.status().state === "offline");
    await hub(dataDir, port);
    counter.engine.kick(); // waits out the backoff: still offline
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(counter.engine.status().state).toBe("offline");
    counter.engine.retryNow();
    await eventually(async () => (await counter.engine.pendingCount()) === 0);
    expect(counter.engine.status().state).not.toBe("offline");
  });

  it("lets a device follow its hub to a new address with the same token", async () => {
    const h = await hub();
    const { counter, counterCredentials } = await pairedShop(h);
    const { dataDir } = h;
    await h.app.close();
    hubs.splice(hubs.indexOf(h), 1);
    await counter.sell("while-moving");
    await eventually(() => counter.engine.status().state === "offline");

    // The hub comes back on another port, as after a new IP address.
    const moved = await hub(dataDir, 0);
    expect(moved.url).not.toBe(h.url);
    const client = createHubClient({ baseUrl: moved.url, token: counterCredentials.deviceToken });
    expect(await client.me()).toEqual({
      tenantId: "shop-a",
      outletId: "kl1",
      deviceId: counterCredentials.deviceId,
      hubName: "Test hub",
      hubId: counterCredentials.hubId,
    });
    await counter.engine.stop();
    counter.connect(moved.url, counterCredentials);
    await eventually(async () => (await counter.engine.pendingCount()) === 0);
    await eventually(() => counter.engine.status().live);

    // Another shop's hub at that address wouldn't know the token.
    const stranger = await hub();
    const refused = await createHubClient({
      baseUrl: stranger.url,
      token: counterCredentials.deviceToken,
    })
      .me()
      .catch((e: HubError) => e);
    expect((refused as HubError).kind).toBe("unauthorized");
  });

  it("lists and removes devices for the POS app, which can't remove itself", async () => {
    const h = await hub();
    const { counterCredentials, phoneCredentials, phone } = await pairedShop(h);
    const counterApi = createHubClient({ baseUrl: h.url, token: counterCredentials.deviceToken });
    const { devices: list } = await counterApi.devices();
    expect(list.map((d) => [d.code, d.name, d.removedAt])).toEqual([
      ["T1", "Counter", null],
      ["T2", "Waiter phone", null],
    ]);
    const self = await counterApi.removeDevice(counterCredentials.deviceId).catch((e) => e);
    expect((self as HubError).message).toMatch(/can't remove itself/);
    const after = await counterApi.removeDevice(phoneCredentials.deviceId);
    expect(after.devices[1]?.removedAt).not.toBeNull();
    await eventually(() => phone.engine.status().stoppedBy === "unauthorized");
  });

  it("syncs catalog changes between devices, the first to reach the hub winning", async () => {
    const h = await hub();
    const { counter, phone } = await pairedShop(h);
    const db = await import("@openkedai/db");
    const [product] = (await db.exportCatalogRows(phone.open.db, "shop-a")).products;
    if (!product) throw new Error("no product");
    await db.saveProduct(phone.open.db, shopA, {
      id: product.id,
      name: "Nasi lemak special",
      price: 1590,
      taxCode: "SR6",
      categoryId: product.categoryId,
    });
    phone.engine.kick();
    await eventually(
      async () =>
        (await db.loadCatalog(counter.open.db, shopA)).products[0]?.name === "Nasi lemak special",
    );
    expect(counter.changes).toContain("catalog");
  });

  it("sends a change to only a payment type or a table, with no menu change beside it", async () => {
    const h = await hub();
    const { counter, phone } = await pairedShop(h);
    const db = await import("@openkedai/db");
    // A push resends rows from the second before the last one: let the menu rows age past that.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    phone.engine.kick();
    await phone.engine.settled();
    await db.saveTender(phone.open.db, shopA, { name: "Maybank card", method: "card" });
    phone.engine.kick();
    await eventually(async () =>
      (await db.loadTenders(counter.open.db, shopA)).some((t) => t.name === "Maybank card"),
    );
    await db.saveTable(phone.open.db, shopA, { areaId: null, name: "12" });
    phone.engine.kick();
    await eventually(async () =>
      (await db.loadFloor(counter.open.db, shopA)).tables.some((t) => t.name === "12"),
    );
  }, 15_000);

  it("uses each pairing code once, and limits wrong codes", async () => {
    const h = await hub();
    const { pairing } = await pairedShop(h);
    const client = createHubClient({ baseUrl: h.url });
    await expect(client.pair({ code: pairing.code, deviceName: "Again" })).rejects.toMatchObject({
      kind: "unauthorized",
    });
    for (let i = 0; i < 9; i++)
      await client.pair({ code: "2222-2222", deviceName: "Guess" }).catch(() => {});
    await expect(client.pair({ code: "2222-2222", deviceName: "Guess" })).rejects.toMatchObject({
      status: 429,
    });
  });

  it("serves several separate shops, each device seeing only its own", async () => {
    const h = await hub();
    const { counterCredentials } = await pairedShop(h);
    const other = await device({ shop: { tenantId: "shop-b", outletId: "pj1" } });
    await other.sell("b1");
    const client = createHubClient({ baseUrl: h.url });
    await expect(client.claim(await other.claimRequest("WRONG-CODE"))).rejects.toMatchObject({
      kind: "unauthorized",
    });
    const credentials = await client.claim(await other.claimRequest());
    expect(credentials).toMatchObject({ tenantId: "shop-b", deviceCode: "T1" });
    await expect(client.claim(await other.claimRequest())).rejects.toMatchObject({ status: 409 });
    other.connect(h.url, credentials);
    await other.engine.settled();

    const a = createHubClient({ baseUrl: h.url, token: counterCredentials.deviceToken });
    const b = createHubClient({ baseUrl: h.url, token: credentials.deviceToken });
    const aOrders = (await a.pullEvents(0, 500)).events.map(
      (e) => (e as { orderId?: string }).orderId,
    );
    const bOrders = (await b.pullEvents(0, 500)).events.map(
      (e) => (e as { orderId?: string }).orderId,
    );
    expect(new Set(aOrders)).toEqual(new Set(["o1"]));
    expect(new Set(bOrders)).toEqual(new Set(["b1"]));
    expect((await b.catalog()).rows.outlets.map((o) => o.id)).toEqual(["pj1"]);
    expect(h.registry.tenantIds()).toEqual(["shop-a", "shop-b"]);
    expect((await a.info()).claimed).toBe(true);
  });

  it("rejects bad uploads and accepts gzip from any client", async () => {
    const h = await hub();
    const counter = await device({ shop: shopA });
    const request = await counter.claimRequest();
    const client = createHubClient({ baseUrl: h.url });
    await expect(client.claim({ ...request, outletId: "missing" })).rejects.toMatchObject({
      kind: "rejected",
    });
    const foreign = {
      ...request,
      catalog: {
        ...request.catalog,
        staff: request.catalog.staff.map((s) => ({ ...s, tenantId: "shop-x" })),
      },
    };
    await expect(client.claim(foreign)).rejects.toMatchObject({ kind: "rejected" });
    const raw = await fetch(`${h.url}/api/hub/claim`, {
      method: "POST",
      headers: { "content-type": "application/json", "content-encoding": "gzip" },
      body: gzipJson({ nope: true }),
    });
    expect(raw.status).toBe(400);
    expect(((await raw.json()) as { error: string }).error).toBe("Invalid request");
    expect(h.registry.isClaimed()).toBe(false);
  });

  it("serves plugin POS items and device routes to paired devices", async () => {
    const plugin = definePlugin({
      id: "grab",
      name: "Grab",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      contributes: { tenders: [{ id: "grabpay", name: "GrabPay", method: "ewallet" }] },
      setup(api) {
        api.route({
          method: "GET",
          path: "/hello",
          access: "device",
          handler: (_request, ctx) => ({ shop: ctx.tenantId }),
        });
      },
    });
    const h = await hub(undefined, 0, [plugin]);
    const { counterCredentials, phone } = await pairedShop(h);
    await phone.engine.settled();
    const extras = await phone.engine.extras();
    expect(extras?.tenders.map((t) => t.id)).toEqual(["grab:grabpay"]);
    const hello = await fetch(`${h.url}/api/ext/grab/hello`, {
      headers: { authorization: `Bearer ${counterCredentials.deviceToken}` },
    });
    expect(await hello.json()).toEqual({ shop: "shop-a" });
    expect((await fetch(`${h.url}/api/ext/grab/hello`)).status).toBe(401);
    expect(SETUP_CODE).toBeTruthy();
  });

  it("picks up plugin POS items added while the hub was restarted", async () => {
    const plugin = definePlugin({
      id: "grab",
      name: "Grab",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      contributes: { tenders: [{ id: "grabpay", name: "GrabPay", method: "ewallet" }] },
    });
    const h = await hub();
    const { phone } = await pairedShop(h);
    await phone.engine.settled();
    expect((await phone.engine.extras())?.tenders).toEqual([]);
    const { dataDir, port } = h;
    await h.app.close();
    hubs.splice(hubs.indexOf(h), 1);

    // Plugins load when the hub starts; the catalog hasn't changed, only the plugins.
    await hub(dataDir, port, [plugin]);
    await eventually(async () => (await phone.engine.extras())?.tenders.length === 1);
    expect((await phone.engine.extras())?.tenders.map((t) => t.id)).toEqual(["grab:grabpay"]);
  });

  it("tells devices when saved plugin settings change what the plugin adds to the POS", async () => {
    const plugin = definePlugin({
      id: "reader",
      name: "Reader",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      settings: [{ key: "enabled", type: "boolean", default: false, label: "On" }],
      contributes: (settings) =>
        settings.enabled ? { tenders: [{ id: "card", name: "Card reader", method: "card" }] } : {},
    });
    const h = await hub(undefined, 0, [plugin]);
    const { phone } = await pairedShop(h);
    await phone.engine.settled();
    expect((await phone.engine.extras())?.tenders).toEqual([]);
    expect(h.kernel.saveSettings("shop-a", "reader", { enabled: true })).toEqual({ saved: true });
    await eventually(async () => (await phone.engine.extras())?.tenders.length === 1);
    expect(phone.changes.some((change) => change.includes("extras"))).toBe(true);
  });

  it("stops syncing a device whose token was revoked, and says why", async () => {
    const h = await hub();
    const { phone, phoneCredentials } = await pairedShop(h);
    await phone.engine.settled();
    h.registry.revokeDevice(
      { tenantId: "shop-a", deviceId: phoneCredentials.deviceId },
      new Date(),
    );
    await phone.sell("late");
    await eventually(() => phone.engine.status().state === "error");
    expect(phone.engine.status()).toMatchObject({
      error: "This device was removed from the hub",
      stoppedBy: "unauthorized",
    });
    phone.engine.kick(); // stays stopped
    expect(phone.engine.status().state).toBe("error");
    expect(await phone.engine.pendingCount()).toBe(3);
  });
});
