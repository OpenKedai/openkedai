import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HubClient } from "@openkedai/api-client";
import { malaysia } from "@openkedai/country-my";
import { getLocalSetting } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { type FoundService, HUB_API_VERSION, hubProof, tokenHash } from "@openkedai/sync";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext } from "./context";
import { findOwnHub, followsOnNetwork, hubsNearby } from "./discovery";
import type { ClientFactory, HubConnection } from "./hub";
import { setUp } from "./setup";

const dir = mkdtempSync(join(tmpdir(), "openkedai-discovery-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let shop: OpenDatabase;
let ctx: PosContext;
let file = 0;

beforeEach(async () => {
  shop = await openDatabase(join(dir, `shop-${++file}.sqlite`));
  await setUp(shop.db, malaysia, {
    outletName: "Kedai",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: null,
    sampleMenu: true,
  });
  const loaded = await loadPosContext(shop.db, shop.events, malaysia);
  if (!loaded) throw new Error("not set up");
  ctx = loaded;
});
afterEach(() => shop.close());

const TOKEN = "t".repeat(43);
const connection = (): HubConnection => ({
  url: "http://192.168.1.20:8080",
  token: TOKEN,
  name: "Kedai hub",
  hubId: "hub-a",
});
const service = (address: string, id = "hub-a"): FoundService => ({
  name: "Kedai hub",
  addresses: [address],
  port: 8080,
  txt: { api: String(HUB_API_VERSION), id },
});

/** The shop's hub, now at `url`, holding this device's token; `sent` records tokens sent. */
function hubAt(url: string) {
  const sent: string[] = [];
  const make: ClientFactory = (base, token) => {
    if (base !== url) throw new Error(`nothing at ${base}`);
    if (token) sent.push(token);
    return {
      baseUrl: base,
      info: async () => ({
        apiVersion: HUB_API_VERSION,
        serverVersion: "1",
        name: "Kedai hub",
        claimed: true,
        hubId: "hub-a",
      }),
      prove: async (_deviceId: string, nonce: string) => ({
        hubId: "hub-a",
        proofs: [hubProof(tokenHash(TOKEN), nonce)],
      }),
      me: async () => ({
        tenantId: ctx.tenantId,
        outletId: ctx.outletId,
        deviceId: ctx.deviceId,
        hubName: "Kedai hub (moved)",
        hubId: "hub-a",
      }),
    } as unknown as HubClient;
  };
  return { make, sent };
}

describe("finding the hub on the network (M8.5)", () => {
  it("follows the hub to its new address and remembers it", async () => {
    const hub = hubAt("http://192.168.1.31:8080");
    const browse = async () => [service("192.168.1.31")];
    const found = await findOwnHub(ctx, connection(), browse, hub.make);
    expect(found).toEqual({
      url: "http://192.168.1.31:8080",
      token: TOKEN,
      name: "Kedai hub (moved)",
      hubId: "hub-a",
    });
    expect(hub.sent).toEqual([TOKEN]);
    expect(await getLocalSetting(ctx.db, "hub.url")).toBe("http://192.168.1.31:8080");
    expect(await getLocalSetting(ctx.db, "hub.name")).toBe("Kedai hub (moved)");
    expect(await getLocalSetting(ctx.db, "hub.id")).toBe("hub-a");
  });

  it("keeps the connection when the hub is still at its address, or isn't around", async () => {
    const hub = hubAt("http://192.168.1.31:8080");
    expect(
      await findOwnHub(ctx, connection(), async () => [service("192.168.1.20")], hub.make),
    ).toEqual(connection());
    expect(await findOwnHub(ctx, connection(), async () => [], hub.make)).toBeNull();
    expect(
      await findOwnHub(ctx, connection(), async () => [service("192.168.1.31", "hub-b")], hub.make),
    ).toBeNull();
    expect(hub.sent).toEqual([]);
    expect(await getLocalSetting(ctx.db, "hub.url")).toBeUndefined();
  });

  it("follows only hubs on the shop's own network", () => {
    expect(followsOnNetwork(connection())).toBe(true);
    expect(followsOnNetwork({ ...connection(), url: "https://pos.example.my" })).toBe(false);
  });

  it("lists hubs nearby for joining, and none where the app can't browse", async () => {
    expect(await hubsNearby(null)).toEqual([]);
    expect(await hubsNearby(async () => [service("192.168.1.31")])).toEqual([
      {
        name: "Kedai hub",
        urls: ["http://192.168.1.31:8080"],
        hubId: "hub-a",
        apiVersion: HUB_API_VERSION,
      },
    ]);
    expect(
      await hubsNearby(async () => {
        throw new Error("no permission");
      }),
    ).toEqual([]);
  });
});
