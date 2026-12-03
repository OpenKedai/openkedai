import { createHubClient } from "@openkedai/api-client";
import {
  type Browse,
  type Credentials,
  type FoundService,
  HUB_SERVICE,
  HubFollower,
  locateHub,
} from "@openkedai/sync";
import { Bonjour } from "bonjour-service";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, eventually, newDevice, startHub } from "./hub.testkit";
import { hubTxt } from "./mdns";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
const devices: Device[] = [];
const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  for (const device of devices.splice(0)) await device.close();
  for (const hub of hubs.splice(0)) await hub.app.close();
});

async function hub(...args: Parameters<typeof startHub>) {
  const started = await startHub(...args);
  hubs.push(started);
  return started;
}

async function stop(h: Hub) {
  await h.app.close();
  hubs.splice(hubs.indexOf(h), 1);
}

/** Shop A's counter, moved onto the hub and syncing. */
async function counterOn(h: Hub) {
  const counter = await newDevice({ shop: { tenantId: "shop-a", outletId: "kl1" } });
  devices.push(counter);
  const credentials = await createHubClient({ baseUrl: h.url }).claim(await counter.claimRequest());
  counter.connect(h.url, credentials);
  await counter.engine.settled();
  return { counter, credentials };
}

/**
 * What the POS app does (M8.5): follows the engine's status, and once the hub
 * is lost, looks for it with `browse` and reconnects where it is found.
 */
function follow(counter: Device, credentials: Credentials, startUrl: string, browse: Browse) {
  let url = startUrl;
  const moves: string[] = [];
  let hubId = credentials.hubId;
  const follower = new HubFollower({
    firstAfterMs: 50,
    everyMs: 200,
    search: () =>
      locateHub({
        device: {
          url,
          token: credentials.deviceToken,
          tenantId: credentials.tenantId,
          deviceId: credentials.deviceId,
          ...(hubId && { hubId }),
        },
        browse,
        client: (base, token) =>
          createHubClient({ baseUrl: base, timeoutMs: 1000, ...(token && { token }) }),
      }),
    onFound: (found) => {
      if (found.url === url) return counter.engine.kick();
      url = found.url;
      hubId = found.hubId ?? hubId;
      moves.push(found.url);
      void counter.engine.stop().then(() => watch(counter.connect(url, credentials)));
    },
  });
  cleanups.push(() => follower.stop());
  // The app feeds the follower from the engine's status callback; polling does the same here.
  const watch = (engine: Device["engine"]) => {
    const poll = setInterval(() => follower.update(engine.status()), 10);
    cleanups.push(() => clearInterval(poll));
  };
  watch(counter.engine);
  return { moves };
}

describe("following the hub to a new address (M8.5)", () => {
  it("reconnects on its own when the hub comes back on another address", async () => {
    const h = await hub();
    const { counter, credentials } = await counterOn(h);
    // The network as the device's mDNS browser sees it: whatever hub is running now.
    let advertised: FoundService[] = [];
    const browse: Browse = async () => advertised;
    const { moves } = follow(counter, credentials, h.url, browse);

    const { dataDir } = h;
    await stop(h);
    await counter.sell("while-moving");
    await eventually(() => counter.engine.status().state === "offline");

    // Another shop's hub shows up first; the device doesn't follow it.
    const stranger = await hub();
    advertised = [
      {
        name: "Other hub",
        addresses: ["127.0.0.1"],
        port: stranger.port,
        txt: hubTxt(stranger.registry.hubId()),
      },
    ];
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(moves).toEqual([]);

    // The shop's hub restarts on another port, as after getting a new IP address.
    const moved = await hub(dataDir);
    advertised = [
      ...advertised,
      {
        name: "Test hub",
        addresses: ["127.0.0.1"],
        port: moved.port,
        txt: hubTxt(moved.registry.hubId()),
      },
    ];
    await eventually(() => moves.length === 1);
    expect(moves).toEqual([moved.url]);
    await eventually(async () => (await counter.engine.pendingCount()) === 0);
    await eventually(() => counter.engine.status().live);
  });

  it.runIf(process.env.OPENKEDAI_TEST_MDNS === "1")(
    "finds the restarted hub over real mDNS",
    async () => {
      const network = { mdns: true, host: "0.0.0.0" };
      const h = await hub(undefined, 0, [], network);
      const { counter, credentials } = await counterOn(h);
      const { moves } = follow(counter, credentials, h.url, browseMdns);
      const { dataDir } = h;
      await stop(h);
      await counter.sell("while-moving");
      const moved = await hub(dataDir, 0, [], network);
      await eventually(() => moves.length === 1, 30_000);
      expect(moves[0]).toMatch(new RegExp(`:${moved.port}$`));
      await eventually(async () => (await counter.engine.pendingCount()) === 0, 10_000);
    },
    60_000,
  );
});

/** A real mDNS browse, as the app's native module does it. */
async function browseMdns(timeoutMs: number): Promise<FoundService[]> {
  const bonjour = new Bonjour();
  const found: FoundService[] = [];
  const browser = bonjour.find({ type: HUB_SERVICE.type, protocol: HUB_SERVICE.protocol }, (s) =>
    found.push({
      name: s.name,
      addresses: s.addresses ?? [],
      port: s.port,
      txt: (s.txt ?? {}) as Record<string, string>,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, timeoutMs));
  browser.stop();
  bonjour.destroy();
  return found;
}
