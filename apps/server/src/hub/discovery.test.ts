import { createHubClient } from "@openkedai/api-client";
import {
  HUB_API_VERSION,
  HUB_TXT,
  hubProof,
  nearbyHubs,
  type ProveResult,
  tokenHash,
} from "@openkedai/sync";
import { afterEach, describe, expect, it } from "vitest";
import { type Device, newDevice, startHub } from "./hub.testkit";
import { hubHost, hubTxt } from "./mdns";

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

/** A hub with one shop, claimed from its counter, and a second device paired. */
async function shopOn(h: Hub) {
  const counter = await newDevice({ shop: { tenantId: "shop-a", outletId: "kl1" } });
  devices.push(counter);
  const client = createHubClient({ baseUrl: h.url });
  const counterCredentials = await client.claim(await counter.claimRequest());
  const owner = createHubClient({ baseUrl: h.url, token: counterCredentials.deviceToken });
  const { code } = await owner.createPairingCode();
  const phoneCredentials = await client.pair({ code, deviceName: "Phone" });
  return { counterCredentials, phoneCredentials, owner };
}

const NONCE = "a-nonce-of-sixteen-or-more";

describe("hub discovery (M8.5)", () => {
  it("keeps its hub id across restarts and hands it to devices", async () => {
    const h = await hub();
    const { counterCredentials } = await shopOn(h);
    const first = (await createHubClient({ baseUrl: h.url }).info()).hubId;
    expect(first).toMatch(/^[\w-]{16}$/);
    expect(counterCredentials.hubId).toBe(first);

    const { dataDir } = h;
    await h.app.close();
    hubs.splice(hubs.indexOf(h), 1);
    const restarted = await hub(dataDir);
    expect((await createHubClient({ baseUrl: restarted.url }).info()).hubId).toBe(first);

    const other = await hub();
    expect((await createHubClient({ baseUrl: other.url }).info()).hubId).not.toBe(first);
  });

  it("advertises under a host name of its own, not the computer's", () => {
    // Announcing the computer's own name clashes with the OS's responder (macOS, avahi),
    // which then renames the computer, and the record points at a name nobody answers.
    expect(hubHost("973e5OER2XVvcmtN")).toBe("openkedai-973e5oer2xvvcmtn.local");
    expect(hubHost("a_b.c")).toBe("openkedai-a-b-c.local");
  });

  it("advertises its API version and hub id in the mDNS record", () => {
    expect(hubTxt("hub-123")).toEqual({
      [HUB_TXT.api]: String(HUB_API_VERSION),
      [HUB_TXT.id]: "hub-123",
    });
    const [found] = nearbyHubs([
      { name: "Test hub", addresses: ["192.168.1.20"], port: 8080, txt: hubTxt("hub-123") },
    ]);
    expect(found).toEqual({
      name: "Test hub",
      urls: ["http://192.168.1.20:8080"],
      hubId: "hub-123",
      apiVersion: HUB_API_VERSION,
    });
  });

  it("proves it holds a device's token without the device sending it", async () => {
    const h = await hub();
    const { counterCredentials, phoneCredentials, owner } = await shopOn(h);
    const anyone = createHubClient({ baseUrl: h.url });

    const proved: ProveResult = await anyone.prove(counterCredentials.deviceId, NONCE);
    expect(proved.hubId).toBe(counterCredentials.hubId);
    expect(proved.proofs).toEqual([hubProof(tokenHash(counterCredentials.deviceToken), NONCE)]);
    // Another nonce, another proof: an old answer can't be replayed.
    const again = await anyone.prove(counterCredentials.deviceId, `${NONCE}-2`);
    expect(again.proofs).not.toContain(proved.proofs[0]);

    // A removed device has no working token, so nothing to prove.
    await owner.removeDevice(phoneCredentials.deviceId);
    expect((await anyone.prove(phoneCredentials.deviceId, NONCE)).proofs).toEqual([]);

    // Another hub doesn't know the device at all.
    const stranger = await hub();
    await createHubClient({ baseUrl: stranger.url }).info();
    const fromStranger = await createHubClient({ baseUrl: stranger.url }).prove(
      counterCredentials.deviceId,
      NONCE,
    );
    expect(fromStranger.proofs).toEqual([]);
    expect(fromStranger.hubId).not.toBe(counterCredentials.hubId);
  });

  it("refuses a nonce too short to be a challenge", async () => {
    const h = await hub();
    const refused = await createHubClient({ baseUrl: h.url })
      .prove("device", "short")
      .catch((error: unknown) => error);
    expect(refused).toMatchObject({ kind: "rejected", status: 400 });
  });
});
