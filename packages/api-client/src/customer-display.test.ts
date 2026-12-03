import type { DisplayFeed, DisplayState } from "@openkedai/sync";
import { describe, expect, it } from "vitest";
import {
  CustomerDisplay,
  DISPLAY_KEYS,
  DISPLAY_OFFLINE_MS,
  DISPLAY_THANKS_MS,
} from "./customer-display";
import type { FetchLike, SocketLike } from "./runtime";

function storage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    map,
  };
}

const credentials = {
  tenantId: "shop-a",
  outletId: "kl1",
  deviceId: "display-1",
  registerId: "till-1",
  displayToken: "d".repeat(43),
};

const order: DisplayState = {
  session: "s1",
  seq: 1,
  phase: "order",
  order: {
    lines: [{ id: "l1", name: "Milo", quantity: 2, options: [], amount: 1000 }],
    subtotal: 1000,
    discountTotal: 0,
    serviceCharge: { rateBasisPoints: 0, amount: 0 },
    taxes: [],
    pricesIncludeTax: true,
    total: 1000,
  },
};

/** A pretend hub: answers the display's routes and lets the test speak on its socket. */
function fakeHub() {
  const hub = {
    state: null as DisplayState | null,
    qrVersion: 1,
    status: 200,
    down: false,
    calls: [] as string[],
    socket: undefined as SocketLike | undefined,
    hello: undefined as string | undefined,
  };
  const feed = (): DisplayFeed => ({
    shopName: "Kedai Ah Seng",
    language: "ms",
    secondLanguage: "en",
    currency: { symbol: "RM", minorUnits: 2 },
    staticQr: true,
    qrVersion: hub.qrVersion,
    state: hub.state,
    now: new Date().toISOString(),
  });
  const fetch: FetchLike = async (url, init) => {
    const path = url.replace("http://hub", "");
    hub.calls.push(`${init.method} ${path}`);
    if (hub.down) throw new Error("down");
    const body =
      path === "/api/display/pair"
        ? credentials
        : path === "/api/display/qr"
          ? { image: `data:image/png;base64,v${hub.qrVersion}` }
          : hub.status === 200
            ? feed()
            : { error: "no", update: "app" };
    return {
      ok: hub.status === 200,
      status: hub.status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  };
  const socketFactory = (): SocketLike => {
    const socket: SocketLike = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send: (data: string) => {
        hub.hello = data;
      },
      close: () => undefined,
    };
    hub.socket = socket;
    return socket;
  };
  const say = (message: object) =>
    hub.socket?.onmessage?.({ data: JSON.stringify(message) } as never);
  return {
    hub,
    fetch,
    socketFactory,
    open: () => {
      hub.socket?.onopen?.();
      say({ type: "ready" });
    },
    say,
    drop: () => hub.socket?.onclose?.(),
  };
}

function setUp(saved: Record<string, string> = {}) {
  const fake = fakeHub();
  const clock = { now: Date.parse("2026-12-02T06:00:00Z") };
  const timers = new Map<number, { run: () => void; at: number }>();
  let next = 0;
  const display = new CustomerDisplay({
    baseUrl: "http://hub",
    storage: storage(saved),
    fetch: fake.fetch,
    socket: fake.socketFactory,
    onChange: () => undefined,
    now: () => new Date(clock.now),
    timers: {
      setTimeout: (run, ms) => {
        next += 1;
        timers.set(next, { run, at: clock.now + ms });
        return next;
      },
      clearTimeout: (timer) => void timers.delete(timer as number),
    },
  });
  /** Moves the clock on and runs the timers due. */
  const advance = async (ms: number) => {
    clock.now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= clock.now) {
        timers.delete(id);
        timer.run();
      }
    }
    await settle();
  };
  return { ...fake, display, advance, clock };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const paired = { [DISPLAY_KEYS.device]: JSON.stringify(credentials) };

describe("a customer display (ADR 0041)", () => {
  it("pairs, keeps its key, says hello with it and shows the idle screen", async () => {
    const t = setUp();
    expect(t.display.state).toMatchObject({ status: "unpaired", screen: "pairing" });
    await t.display.pair("ABCD-EFGH", "Counter display");
    t.open();
    await settle();
    expect(t.hub.calls[0]).toBe("POST /api/display/pair");
    expect(JSON.parse(t.hub.hello ?? "{}")).toEqual({
      type: "hello",
      token: credentials.displayToken,
    });
    expect(t.display.state).toMatchObject({ status: "live", screen: "idle", qrImage: null });
    expect(t.display.state.feed?.shopName).toBe("Kedai Ah Seng");
  });

  it("fetches the till's state when the hub says so", async () => {
    const t = setUp(paired);
    t.display.start();
    t.open();
    await settle();
    t.hub.state = order;
    t.say({ type: "display" });
    await settle();
    expect(t.display.state.screen).toBe("order");
    expect(t.display.state.feed?.state?.order?.total).toBe(1000);
  });

  it("keeps the order through a short blip, then shows idle after 60 s offline, and comes back", async () => {
    const t = setUp(paired);
    t.display.start();
    t.open();
    t.hub.state = order;
    await t.display.refresh();
    t.hub.down = true;
    t.drop();
    await settle();
    expect(t.display.state).toMatchObject({ status: "offline", screen: "order" });
    await t.advance(DISPLAY_OFFLINE_MS - 5000);
    expect(t.display.state.screen).toBe("order");
    await t.advance(6000);
    expect(t.display.state).toMatchObject({ status: "offline", screen: "idle" });
    t.hub.down = false;
    await t.advance(10_000); // the reconnect timer
    t.open();
    await settle();
    expect(t.display.state).toMatchObject({ status: "live", screen: "order" });
  });

  it("shows a thank-you 30 s at most", async () => {
    const t = setUp(paired);
    t.display.start();
    t.open();
    await settle();
    t.hub.state = { session: "s1", seq: 9, phase: "thanks", thanks: { paid: 1000, change: 0 } };
    await t.display.refresh();
    expect(t.display.state.screen).toBe("thanks");
    await t.advance(DISPLAY_THANKS_MS + 1);
    expect(t.display.state.screen).toBe("idle");
  });

  it("is removed when the hub says so or refuses its key, and outdated on 426", async () => {
    const t = setUp(paired);
    t.display.start();
    t.open();
    await settle();
    t.say({ type: "removed" });
    expect(t.display.state).toMatchObject({ status: "removed", screen: "pairing" });

    const refused = setUp(paired);
    refused.hub.status = 401;
    await refused.display.refresh();
    expect(refused.display.state.status).toBe("removed");

    const old = setUp(paired);
    old.hub.status = 426;
    await old.display.refresh();
    expect(old.display.state.status).toBe("outdated");
  });

  it("fetches the static QR once per version, only when a state asks for it", async () => {
    const t = setUp(paired);
    t.display.start();
    t.open();
    t.hub.state = order;
    await t.display.refresh();
    expect(t.hub.calls.filter((call) => call.endsWith("/qr"))).toHaveLength(0);
    t.hub.state = {
      session: "s1",
      seq: 2,
      phase: "payment",
      payment: { due: 1000, method: "qr", qr: { kind: "static" } },
    };
    await t.display.refresh();
    await settle();
    await t.display.refresh();
    await settle();
    expect(t.hub.calls.filter((call) => call.endsWith("/qr"))).toHaveLength(1);
    expect(t.display.state.qrImage).toBe("data:image/png;base64,v1");
    t.hub.qrVersion = 2;
    await t.display.refresh();
    await settle();
    expect(t.hub.calls.filter((call) => call.endsWith("/qr"))).toHaveLength(2);
    expect(t.display.state.qrImage).toBe("data:image/png;base64,v2");
    t.hub.state = order;
    await t.display.refresh();
    expect(t.display.state.qrImage).toBeNull();
  });

  it("forgets its pairing when unpaired", async () => {
    const t = setUp(paired);
    t.display.start();
    t.display.unpair();
    expect(t.display.state).toMatchObject({ status: "unpaired", screen: "pairing" });
  });
});
