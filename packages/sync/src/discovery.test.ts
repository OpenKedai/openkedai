import { describe, expect, it } from "vitest";
import {
  type DiscoveryClient,
  type FoundService,
  hubProof,
  locateHub,
  nearbyHubs,
  tokenHash,
} from "./discovery";
import { HUB_API_VERSION } from "./version";

const service = (overrides: Partial<FoundService> = {}): FoundService => ({
  name: "Kedai hub",
  addresses: ["192.168.1.20"],
  port: 8080,
  txt: { api: String(HUB_API_VERSION), id: "hub-a" },
  ...overrides,
});

describe("nearbyHubs", () => {
  it("turns services into hub addresses, one entry per hub", () => {
    expect(
      nearbyHubs([
        service({ addresses: ["192.168.1.20", "fe80::1", "169.254.3.4"] }),
        // The same hub seen on a second interface.
        service({ addresses: ["10.0.0.5"] }),
        service({ name: "Old hub", txt: {}, addresses: ["192.168.1.30"], port: 9000 }),
        service({ name: "No address", addresses: ["fe80::2"], txt: { id: "hub-c" } }),
      ]),
    ).toEqual([
      {
        name: "Kedai hub",
        urls: ["http://192.168.1.20:8080", "http://10.0.0.5:8080"],
        hubId: "hub-a",
        apiVersion: HUB_API_VERSION,
      },
      { name: "Old hub", urls: ["http://192.168.1.30:9000"] },
    ]);
  });
});

describe("hubProof", () => {
  it("is keyed by the token's hash, so only a hub holding it can answer", () => {
    expect(tokenHash("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    const proof = hubProof(tokenHash("token-1"), "nonce-0123456789");
    expect(proof).toMatch(/^[0-9a-f]{64}$/);
    expect(hubProof(tokenHash("token-2"), "nonce-0123456789")).not.toBe(proof);
    expect(hubProof(tokenHash("token-1"), "nonce-9876543210")).not.toBe(proof);
  });
});

/** Fake hubs by URL: which token hashes they hold, and who those tokens are. */
function network(
  hubs: Record<
    string,
    {
      hubId: string;
      tokens: string[];
      tenantId?: string;
      down?: boolean;
      api?: number;
      minApi?: number;
    }
  >,
) {
  const calls: string[] = [];
  const client = (url: string, token?: string): DiscoveryClient => {
    const hub = hubs[url];
    const reach = (what: string) => {
      calls.push(`${what} ${url}${token ? " with token" : ""}`);
      if (!hub || hub.down) throw new Error("unreachable");
      return hub;
    };
    return {
      info: async () => {
        const h = reach("info");
        return {
          apiVersion: h.api ?? HUB_API_VERSION,
          ...(h.minApi !== undefined && { minApiVersion: h.minApi }),
          serverVersion: "1",
          name: "Kedai hub",
          claimed: true,
          hubId: h.hubId,
        };
      },
      prove: async (_deviceId, nonce) => {
        const h = reach("prove");
        return { hubId: h.hubId, proofs: h.tokens.map((t) => hubProof(tokenHash(t), nonce)) };
      },
      me: async () => {
        const h = reach("me");
        if (!token || !h.tokens.includes(token)) throw new Error("unauthorized");
        return {
          tenantId: h.tenantId ?? "shop-a",
          outletId: "kl1",
          deviceId: "device-1",
          hubName: "Kedai hub",
          hubId: h.hubId,
        };
      },
    };
  };
  return { client, calls };
}

const device = {
  url: "http://192.168.1.20:8080",
  token: "token-1",
  hubId: "hub-a",
  tenantId: "shop-a",
  deviceId: "device-1",
};

describe("locateHub", () => {
  it("follows its own hub to a new address, sending the token only after the proof", async () => {
    const { client, calls } = network({
      "http://192.168.1.31:8080": { hubId: "hub-a", tokens: ["token-1"] },
      "http://192.168.1.40:8080": { hubId: "hub-b", tokens: ["token-9"] },
    });
    const browse = async () => [
      service({ addresses: ["192.168.1.40"], txt: { id: "hub-b" } }),
      service({ addresses: ["192.168.1.31"] }),
    ];
    expect(await locateHub({ device, browse, client })).toEqual({
      url: "http://192.168.1.31:8080",
      hubName: "Kedai hub",
      hubId: "hub-a",
    });
    // Hub B was never asked: its id isn't this device's hub.
    expect(calls).toEqual([
      "info http://192.168.1.31:8080",
      "prove http://192.168.1.31:8080",
      "me http://192.168.1.31:8080 with token",
    ]);
  });

  it("reports the old address when the hub hasn't moved", async () => {
    const { client, calls } = network({});
    const browse = async () => [service()];
    expect(await locateHub({ device, browse, client })).toEqual({ url: device.url });
    expect(calls).toEqual([]);
  });

  it("never sends the token to a hub that can't prove it holds it", async () => {
    // Something on the network claims this hub's id but doesn't know the token.
    const { client, calls } = network({
      "http://192.168.1.66:8080": { hubId: "hub-a", tokens: [] },
    });
    const browse = async () => [service({ addresses: ["192.168.1.66"] })];
    expect(await locateHub({ device, browse, client })).toBeNull();
    expect(calls.some((call) => call.endsWith("with token"))).toBe(false);
  });

  it("tries the hub's other addresses when one doesn't answer", async () => {
    const { client } = network({
      "http://10.0.0.5:8080": { hubId: "hub-a", tokens: ["token-1"], down: true },
      "http://192.168.1.31:8080": { hubId: "hub-a", tokens: ["token-1"] },
    });
    const browse = async () => [service({ addresses: ["10.0.0.5", "192.168.1.31"] })];
    expect((await locateHub({ device, browse, client }))?.url).toBe("http://192.168.1.31:8080");
  });

  it("skips hubs that don't serve its API version or hold the token for another shop", async () => {
    const url = "http://192.168.1.31:8080";
    const browse = async () => [service({ addresses: ["192.168.1.31"] })];
    for (const hub of [
      // Newer, and no longer serving this app's version.
      { api: HUB_API_VERSION + 2, minApi: HUB_API_VERSION + 1 },
      // Older than this app.
      { api: HUB_API_VERSION - 1 },
      { tenantId: "shop-b" },
    ]) {
      const { client, calls } = network({ [url]: { hubId: "hub-a", tokens: ["token-1"], ...hub } });
      expect(await locateHub({ device, browse, client })).toBeNull();
      // The token goes only to a hub that serves this version and proved it holds it.
      expect(calls.some((call) => call.endsWith("with token"))).toBe("tenantId" in hub);
    }
  });

  it("follows a newer hub that still serves its API version", async () => {
    const { client } = network({
      "http://192.168.1.31:8080": {
        hubId: "hub-a",
        tokens: ["token-1"],
        api: HUB_API_VERSION + 1,
        minApi: HUB_API_VERSION,
      },
    });
    const browse = async () => [service({ addresses: ["192.168.1.31"] })];
    expect((await locateHub({ device, browse, client }))?.url).toBe("http://192.168.1.31:8080");
  });

  it("checks every hub with an id for a device paired before hubs had one", async () => {
    const { client } = network({
      "http://192.168.1.40:8080": { hubId: "hub-b", tokens: ["token-9"] },
      "http://192.168.1.31:8080": { hubId: "hub-a", tokens: ["token-1"] },
    });
    const browse = async () => [
      service({ addresses: ["192.168.1.40"], txt: { id: "hub-b" } }),
      service({ addresses: ["192.168.1.31"] }),
      service({ name: "Too old to prove", addresses: ["192.168.1.50"], txt: {} }),
    ];
    const { hubId: _, ...unknownId } = device;
    expect(await locateHub({ device: unknownId, browse, client })).toEqual({
      url: "http://192.168.1.31:8080",
      hubName: "Kedai hub",
      hubId: "hub-a",
    });
  });
});
