import { type HubClient, HubError } from "@openkedai/api-client";
import { malaysia } from "@openkedai/country-my";
import { getLocalSetting, setLocalSetting } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { createTranslator } from "@openkedai/i18n";
import { HUB_API_VERSION, type HubInfo } from "@openkedai/sync";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext } from "./context";
import { type ClientFactory, type HubConnection, hubConnection, moveShopToHub } from "./hub";
import { hubHas, readFeatures, refreshHubFeatures, watchHubFeatures } from "./hub-features";
import { hubErrorMessage } from "./hub-messages";
import { setUp } from "./setup";

let shop: OpenDatabase;
let ctx: PosContext;

beforeEach(async () => {
  shop = await openDatabase(":memory:");
  await setUp(shop.db, malaysia, {
    outletName: "Kedai",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: null,
    sampleMenu: false,
  });
  const loaded = await loadPosContext(shop.db, shop.events, malaysia);
  if (!loaded) throw new Error("not set up");
  ctx = loaded;
});
afterEach(() => shop.close());

/** A hub whose info is `info` (an older hub's shape by default), or that can't be reached. */
function hubWith(info: Partial<HubInfo> | "down" = {}) {
  let asked = 0;
  const make: ClientFactory = (url) =>
    ({
      baseUrl: url,
      info: async () => {
        asked += 1;
        if (info === "down") throw new HubError("unreachable", "Can't reach the hub");
        return {
          apiVersion: HUB_API_VERSION,
          serverVersion: "1",
          name: "Kedai hub",
          claimed: true,
          hubId: "hub-a",
          ...info,
        };
      },
      claim: async () => ({
        tenantId: ctx.tenantId,
        outletId: ctx.outletId,
        deviceId: ctx.deviceId,
        deviceCode: "T1",
        deviceToken: "t".repeat(43),
        hubName: "Kedai hub",
        hubId: "hub-a",
      }),
    }) as unknown as HubClient;
  return { make, asked: () => asked };
}

const moveTo = (hub: ReturnType<typeof hubWith>) =>
  moveShopToHub(ctx, { address: "192.168.1.20", setupCode: "K7QM-2XPA" }, hub.make);

describe("the hub's features (ADR 0035)", () => {
  it("keeps what the hub lists, and has only those", async () => {
    const connection = await moveTo(hubWith({ features: ["qr-orders", "stock-counts"] }));
    // A name this release doesn't know is left out.
    expect(connection.features).toEqual(["qr-orders"]);
    expect(await hubConnection(ctx.db)).toEqual(connection);
    expect(hubHas(connection, "qr-orders")).toBe(true);
    expect(hubHas(connection, "integrated-payments")).toBe(false);
  });

  it("hides every feature behind an older hub that lists none", async () => {
    const connection = await moveTo(hubWith());
    expect(connection.features).toEqual([]);
    expect(hubHas(connection, "qr-orders")).toBe(false);
    expect(hubHas(connection, "integrated-payments")).toBe(false);
    // Single-device mode, and a hub not asked yet, have none either.
    expect(hubHas(null, "qr-orders")).toBe(false);
    expect(hubHas({ url: "http://h", token: "t", name: "h" }, "qr-orders")).toBe(false);
  });

  it("reads saved features leniently", () => {
    expect(readFeatures('["integrated-payments","later"]')).toEqual(["integrated-payments"]);
    expect(readFeatures("not json")).toEqual([]);
    expect(readFeatures('{"qr-orders":true}')).toEqual([]);
  });

  it("asks again, and saves the list only when it changed", async () => {
    const connection: HubConnection = {
      url: "http://192.168.1.20:8080",
      token: "t".repeat(43),
      name: "Kedai hub",
      hubId: "hub-a",
      features: ["qr-orders"],
    };
    // Same list: nothing to do.
    expect(
      await refreshHubFeatures(ctx.db, connection, hubWith({ features: ["qr-orders"] }).make),
    ).toBeNull();
    // Unreachable, or another hub at that address: keep what was known.
    expect(await refreshHubFeatures(ctx.db, connection, hubWith("down").make)).toBeNull();
    const other = hubWith({ hubId: "hub-b", features: [] });
    expect(await refreshHubFeatures(ctx.db, connection, other.make)).toBeNull();
    // The hub was updated and lists more.
    const updated = await refreshHubFeatures(
      ctx.db,
      connection,
      hubWith({ features: ["qr-orders", "integrated-payments"] }).make,
    );
    expect(updated).toEqual({ ...connection, features: ["qr-orders", "integrated-payments"] });
    expect(await getLocalSetting(ctx.db, "hub.features")).toBe(
      '["qr-orders","integrated-payments"]',
    );
    // A connection saved before features were kept asks once and keeps the answer.
    const { features: _, ...unasked } = connection;
    expect((await refreshHubFeatures(ctx.db, unasked, hubWith().make))?.features).toEqual([]);
  });

  it("asks each time the live connection opens, not on every status", async () => {
    await setLocalSetting(ctx.db, "hub.features", "[]");
    const hub = hubWith({ features: ["qr-orders"] });
    const changed: HubConnection[] = [];
    const listen = watchHubFeatures(
      ctx.db,
      { url: "http://h", token: "t", name: "h", features: [] },
      hub.make,
      (updated) => changed.push(updated),
    );
    for (const live of [false, true, true, false, true]) listen({ live });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(hub.asked()).toBe(2);
    expect(changed.map((c) => c.features)).toEqual([["qr-orders"], ["qr-orders"]]);
  });

  it("tells people which side to update", async () => {
    const t = createTranslator("en");
    const tooOld = await moveTo(
      hubWith({ apiVersion: HUB_API_VERSION + 2, minApiVersion: HUB_API_VERSION + 1 }),
    ).catch((error: unknown) => error);
    expect(hubErrorMessage(t, tooOld, "claim")).toBe(
      "This hub no longer works with this version of the app. Update the app.",
    );
    const hubTooOld = await moveTo(hubWith({ apiVersion: HUB_API_VERSION - 1 })).catch(
      (error: unknown) => error,
    );
    expect(hubErrorMessage(t, hubTooOld, "claim")).toBe(
      "This app is newer than the hub. Update the hub, then try again.",
    );
    // A newer hub that still serves this app's version is fine.
    const served = await moveTo(
      hubWith({ apiVersion: HUB_API_VERSION + 1, minApiVersion: HUB_API_VERSION }),
    );
    expect(served.url).toBe("http://192.168.1.20:8080");
  });
});
