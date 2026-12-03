import { CustomerDisplay, createHubClient, type KitchenStorage } from "@openkedai/api-client";
import { type Credentials, type DisplayState, HUB_API_VERSION } from "@openkedai/sync";
import { afterEach, describe, expect, it } from "vitest";
import { type Browser, browser, wizard } from "../backoffice/backoffice.testkit";
import { DISPLAY_STALE_MS, displayFeed } from "./display";
import { eventually, startHub } from "./hub.testkit";
import { LiveHub } from "./live";

const cleanup: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

function memoryStorage(): KitchenStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** A shop set up in the back office, with two tills paired from it. */
async function shop() {
  const hub = await startHub();
  cleanup.push(() => hub.app.close());
  const owner: Browser = browser(hub.url);
  expect((await owner.post("/api/setup", wizard())).status).toBe(200);
  const till = async (name: string): Promise<Credentials> => {
    const { code } = (await owner.post("/api/admin/pairing")).json;
    return createHubClient({ baseUrl: hub.url }).pair({ code, deviceName: name });
  };
  const one = await till("Counter");
  const two = await till("Second till");
  const client = (credentials: Credentials) =>
    createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
  return { hub, owner, one, two, client };
}

function displayOn(url: string) {
  const display = new CustomerDisplay({
    baseUrl: url,
    storage: memoryStorage(),
    onChange: () => {},
  });
  cleanup.push(() => display.stop());
  return display;
}

const state = (seq: number, total: number, session = "s1"): DisplayState => ({
  session,
  seq,
  phase: "order",
  order: {
    lines: [{ id: "l1", name: "Milo 1kg", quantity: 1, options: [], amount: total }],
    subtotal: total,
    discountTotal: 0,
    serviceCharge: { rateBasisPoints: 0, amount: 0 },
    taxes: [],
    pricesIncludeTax: true,
    total,
  },
});

describe("the customer display on a real hub (ADR 0041)", () => {
  it("pairs from a till, shows its idle feed, then the till's state in a blink", async () => {
    const { hub, one, client } = await shop();
    const till = client(one);
    // Nobody watches yet: the hub says so, and keeps the state in memory only.
    expect(await till.displayState(state(1, 100))).toEqual({ watching: 0 });

    const pairing = await till.createDisplayPairingCode();
    expect(pairing.link).toMatch(/\/display#code=[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const display = displayOn(hub.url);
    await display.pair(pairing.code, "Counter display");
    await eventually(() => display.state.status === "live" && display.state.feed !== null);
    expect(display.state.feed).toMatchObject({
      shopName: "Kedai Kopi Aminah",
      language: "en",
      currency: { symbol: "RM", minorUnits: 2 },
      staticQr: false,
      sourceUrl: "https://example.com/openkedai",
    });
    // The till is live, so its last state (sent before the display paired) is still current.
    expect(display.state.screen).toBe("order");

    const started = Date.now();
    expect(await till.displayState(state(2, 2690))).toEqual({ watching: 1 });
    await eventually(() => display.state.feed?.state?.order?.total === 2690);
    // From the till's send to the display holding it (polled every 20 ms here).
    expect(Date.now() - started).toBeLessThan(100);

    // The display is a device of the shop, listed with the till it follows.
    const { devices } = await till.devices();
    const listed = devices.find((device) => device.name === "Counter display");
    expect(listed).toMatchObject({ code: "D1", kind: "display", registerId: one.deviceId });
    expect(devices.find((device) => device.id === one.deviceId)?.kind).toBe("device");
  });

  it("pairs from the back office for a till, never for a display or a stranger", async () => {
    const { hub, owner, one, two, client } = await shop();
    const made = await owner.post("/api/admin/display/pairing", { registerId: two.deviceId });
    expect(made.status).toBe(200);
    const display = displayOn(hub.url);
    await display.pair(made.json.code, "Second display");
    await eventually(() => display.state.status === "live");
    await client(one).displayState(state(1, 111));
    expect((await client(two).displayState(state(1, 222))).watching).toBe(1);
    await eventually(() => display.state.feed?.state?.order?.total === 222);
    // The first till's state never shows on the second's display.
    await client(one).displayState(state(2, 333));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(display.state.feed?.state?.order?.total).toBe(222);

    const { devices } = (await owner.get("/api/admin/devices")).json;
    const shown = devices.find((device: { name: string }) => device.name === "Second display");
    for (const registerId of [shown.id, "nobody"]) {
      const refused = await owner.post("/api/admin/display/pairing", { registerId });
      expect(refused.status).toBe(404);
      expect(refused.json.error).toBe("That till isn't in this shop.");
    }
  });

  it("tells a till when its display comes and goes, and stops a removed display", async () => {
    const { hub, one, client } = await shop();
    const till = client(one);
    const notices: string[] = [];
    const socket = till.live({ onMessage: (m) => notices.push(m.type), onClose: () => {} });
    cleanup.push(() => socket.close());
    await eventually(() => notices.includes("ready"));
    const display = displayOn(hub.url);
    await display.pair((await till.createDisplayPairingCode()).code, "Display");
    await eventually(() => display.state.status === "live");
    // Paired, then connected: the till wakes and sends its state.
    await eventually(() => notices.filter((type) => type === "display").length >= 2);

    const { devices } = await till.devices();
    const shown = devices.find((device) => device.kind === "display");
    if (!shown) throw new Error("no display listed");
    const before = notices.length;
    await till.removeDevice(shown.id);
    await eventually(() => display.state.status === "removed");
    await eventually(() => notices.length > before);
    expect((await till.displayState(state(1, 5))).watching).toBe(0);
    const after = (await till.devices()).devices.find((device) => device.id === shown.id);
    expect(after?.removedAt).not.toBeNull();
  });
});

describe("what a display token may do", () => {
  it("only its own routes: every other route refuses it, and display routes refuse device tokens", async () => {
    const { hub, one, client } = await shop();
    const pairing = await client(one).createDisplayPairingCode();
    const credentials = await createHubClient({ baseUrl: hub.url }).displayPair({
      code: pairing.code,
      name: "Display",
    });
    const call = (method: string, path: string, token: string, body?: unknown) =>
      fetch(`${hub.url}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          "x-openkedai-api": String(HUB_API_VERSION),
          ...(body !== undefined && { "content-type": "application/json" }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    const token = credentials.displayToken;
    expect((await call("GET", "/api/display", token)).status).toBe(200);
    expect(await (await call("GET", "/api/display/qr", token)).json()).toEqual({ image: null });
    for (const [method, path, body] of [
      ["GET", "/api/events?after=0"],
      ["GET", "/api/catalog"],
      ["GET", "/api/kitchen"],
      ["GET", "/api/devices"],
      ["POST", "/api/pairing", {}],
      ["POST", "/api/display/pairing", {}],
      ["POST", "/api/display/state", { state: state(1, 1) }],
    ] as const) {
      const answer = await call(method, path, token, body);
      expect(answer.status, path).toBe(401);
      expect(((await answer.json()) as { error: string }).error, path).toBe(
        "This device isn't paired with this hub",
      );
    }
    expect((await call("GET", "/api/plugins/extras", token)).status).not.toBe(200);

    const refused = await call("GET", "/api/display", one.deviceToken);
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { error: string }).error).toBe(
      "This isn't a customer display's key.",
    );
    expect((await call("GET", "/api/display", "nonsense")).status).toBe(401);

    // A pairing code works once, and a device pairing code pairs no display.
    const again = await call("POST", "/api/display/pair", "", { code: pairing.code, name: "X" });
    expect(again.status).toBe(401);
  });

  it("keeps only the schema's fields, and ignores an older state of the same session", async () => {
    const { hub, one, client } = await shop();
    const till = client(one);
    const display = displayOn(hub.url);
    await display.pair((await till.createDisplayPairingCode()).code, "Display");
    await eventually(() => display.state.status === "live");
    const sneaky = {
      ...state(5, 500),
      staffName: "Aminah",
      order: { ...state(5, 500).order, tableNumber: "12", customerPhone: "012-3456789" },
    };
    const posted = await fetch(`${hub.url}/api/display/state`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${one.deviceToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ state: sneaky }),
    });
    expect(posted.status).toBe(200);
    await eventually(() => display.state.feed?.state?.seq === 5);
    const kept = JSON.stringify(display.state.feed?.state);
    expect(kept).not.toMatch(/Aminah|tableNumber|012-3456789/);

    await till.displayState(state(4, 400));
    await display.refresh();
    expect(display.state.feed?.state?.order?.total).toBe(500);
    // A new app session starts its own count.
    await till.displayState(state(1, 100, "s2"));
    await eventually(() => display.state.feed?.state?.order?.total === 100);

    const tooBig = await fetch(`${hub.url}/api/display/state`, {
      method: "POST",
      headers: { authorization: `Bearer ${one.deviceToken}`, "content-type": "application/json" },
      body: JSON.stringify({ state: { ...state(9, 9), pad: "x".repeat(70_000) } }),
    });
    expect(tooBig.status).toBe(413);
  });
});

describe("a till that went away", () => {
  it("leaves its display idle once its state is a minute old", async () => {
    const { hub, one } = await shop();
    const tenant = await hub.tenants.get(one.tenantId);
    if (!tenant) throw new Error("no shop");
    const live = new LiveHub();
    const display = { tenantId: tenant.id, deviceId: "d", registerId: one.deviceId };
    const config = { publicUrls: [], port: 0, sourceUrl: "" };
    const at = Date.parse("2026-12-02T06:00:00Z");
    live.displays.put(tenant.id, one.deviceId, state(1, 100), at);
    const feed = (ms: number) => displayFeed(tenant, display, { live, config }, new Date(at + ms));
    expect((await feed(DISPLAY_STALE_MS - 1)).state?.seq).toBe(1);
    expect((await feed(DISPLAY_STALE_MS)).state).toBeNull();
    live.disconnect(tenant.id, one.deviceId);
    expect(live.displays.get(tenant.id, one.deviceId)).toBeUndefined();
  });
});
