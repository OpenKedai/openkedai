import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type HubClient, HubError } from "@openkedai/api-client";
import { malaysia } from "@openkedai/country-my";
import { exportCatalogRows, getLocalSetting, loadCatalog } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { HUB_API_VERSION, HUB_FEATURES, hubProof, tokenHash } from "@openkedai/sync";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { LOCAL_KEYS, loadPosContext, type PosContext } from "./context";
import {
  backOfficeCode,
  type ClientFactory,
  changeHubAddress,
  createPairing,
  HubSetupError,
  hubConnection,
  joinHub,
  moveShopToHub,
  rejoinHub,
  removeShopDevice,
  shopDevices,
} from "./hub";
import { setUp } from "./setup";

const dir = mkdtempSync(join(tmpdir(), "openkedai-hub-"));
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

/** A fake hub answering like the real one; `calls` records what was asked. */
function fakeHub(
  options: {
    apiVersion?: number;
    minApiVersion?: number;
    down?: string[];
    refuse?: HubError;
    /** Who the hub says the token belongs to. */
    me?: { tenantId: string; deviceId: string };
    /** The device token the hub holds (a hash of), for proofs; the paired one by default. */
    holds?: string;
    hubId?: string;
  } = {},
) {
  const calls: { url: string; token?: string; method: string; body?: unknown }[] = [];
  const credentials = {
    tenantId: ctx.tenantId,
    outletId: ctx.outletId,
    deviceId: "phone-1",
    deviceCode: "T2",
    deviceToken: "t".repeat(43),
    hubName: "Kedai hub",
    hubId: "hub-a",
  };
  const make: ClientFactory = (url, token) => {
    const call = (method: string, body?: unknown) => {
      calls.push({ url, ...(token && { token }), method, ...(body !== undefined && { body }) });
      if (options.down?.includes(url))
        throw new HubError("unreachable", `Can't reach the hub at ${url}`);
      if (options.refuse && method !== "info") throw options.refuse;
    };
    return {
      baseUrl: url,
      info: async () => {
        call("info");
        return {
          apiVersion: options.apiVersion ?? HUB_API_VERSION,
          ...(options.minApiVersion !== undefined && { minApiVersion: options.minApiVersion }),
          features: [...HUB_FEATURES],
          serverVersion: "1",
          name: "Kedai hub",
          claimed: true,
        };
      },
      claim: async (body: unknown) => {
        call("claim", body);
        return { ...credentials, deviceId: ctx.deviceId, deviceCode: "T1" };
      },
      pair: async (body: unknown) => {
        call("pair", body);
        return credentials;
      },
      catalog: async () => {
        call("catalog");
        const rows = await exportCatalogRows(ctx.db, ctx.tenantId);
        return {
          revision: 4,
          rows: {
            ...rows,
            devices: [
              ...rows.devices,
              {
                ...(rows.devices[0] as (typeof rows.devices)[0]),
                id: "phone-1",
                code: "T2",
                name: "Phone",
              },
            ],
          },
        };
      },
      prove: async (deviceId: string, nonce: string) => {
        call("prove", { deviceId });
        return {
          hubId: options.hubId ?? credentials.hubId,
          proofs: [hubProof(tokenHash(options.holds ?? credentials.deviceToken), nonce)],
        };
      },
      me: async () => {
        call("me");
        return {
          tenantId: options.me?.tenantId ?? ctx.tenantId,
          outletId: ctx.outletId,
          deviceId: options.me?.deviceId ?? ctx.deviceId,
          hubName: "Kedai hub (moved)",
        };
      },
      rejoin: async (body: { deviceId: string }) => {
        call("rejoin", body);
        return {
          ...credentials,
          deviceId: body.deviceId,
          deviceCode: "T1",
          deviceToken: "n".repeat(43),
        };
      },
      devices: async () => {
        call("devices");
        return { devices: [device(ctx.deviceId, "T1"), device("phone-1", "T2")] };
      },
      removeDevice: async (deviceId: string) => {
        call("removeDevice", deviceId);
        return {
          devices: [
            device(ctx.deviceId, "T1"),
            { ...device("phone-1", "T2"), removedAt: "2026-10-28T05:00:00Z" },
          ],
        };
      },
      createSignInCode: async (staffId: string) => {
        call("createSignInCode", staffId);
        return {
          code: "SIGN-1NAB",
          expiresAt: "2026-10-28T05:30:00Z",
          addresses: ["http://10.0.0.5:8080"],
        };
      },
      createPairingCode: async () => {
        call("createPairingCode");
        return {
          code: "K7QM-2XPA",
          expiresAt: "2026-10-27T05:00:00Z",
          addresses: ["http://10.0.0.5:8080", url],
        };
      },
    } as unknown as HubClient;
  };
  return { make, calls };
}

const device = (id: string, code: string) => ({
  id,
  code,
  name: code === "T1" ? "Counter" : "Phone",
  createdAt: "2026-10-27T05:00:00Z",
  removedAt: null as string | null,
  lastSeenAt: null,
});

describe("moving a shop to a hub", () => {
  it("uploads the catalog with the setup code and remembers the hub", async () => {
    const hub = fakeHub();
    const connection = await moveShopToHub(
      ctx,
      { address: "192.168.1.20", setupCode: " K7QM-2XPA " },
      hub.make,
    );
    expect(connection).toEqual({
      url: "http://192.168.1.20:8080",
      token: "t".repeat(43),
      name: "Kedai hub",
      hubId: "hub-a",
      features: [...HUB_FEATURES],
    });
    // The hub id is kept, so the device can find this hub again on the network (M8.5).
    expect(await hubConnection(ctx.db)).toEqual(connection);
    const claim = hub.calls.find((c) => c.method === "claim")?.body as {
      setupCode: string;
      device: { code: string };
      catalog: { products: unknown[]; staff: unknown[] };
    };
    expect(claim.setupCode).toBe("K7QM-2XPA");
    expect(claim.device.code).toBe("T1");
    expect(claim.catalog.products.length).toBeGreaterThan(0);
    expect(claim.catalog.staff).toHaveLength(1);
  });

  it("explains what went wrong", async () => {
    const cases: [ReturnType<typeof fakeHub>, string, HubSetupError["reason"]][] = [
      [fakeHub(), "not an address", "address"],
      [fakeHub({ down: ["http://10.0.0.9:8080"] }), "10.0.0.9", "unreachable"],
      // A newer hub that no longer serves this app's version, and an older hub (ADR 0035).
      [fakeHub({ apiVersion: HUB_API_VERSION + 1 }), "10.0.0.9", "updateApp"],
      [
        fakeHub({ apiVersion: HUB_API_VERSION + 2, minApiVersion: HUB_API_VERSION + 1 }),
        "10.0.0.9",
        "updateApp",
      ],
      [fakeHub({ apiVersion: HUB_API_VERSION - 1 }), "10.0.0.9", "updateHub"],
      [
        fakeHub({ refuse: new HubError("version", "Update the hub.", 426, "hub") }),
        "10.0.0.9",
        "updateHub",
      ],
      [fakeHub({ refuse: new HubError("version", "Another version", 426) }), "10.0.0.9", "version"],
      [
        fakeHub({ refuse: new HubError("unauthorized", "That setup code is wrong", 401) }),
        "10.0.0.9",
        "code",
      ],
      [fakeHub({ refuse: new HubError("rejected", "Already here", 409) }), "10.0.0.9", "refused"],
    ];
    for (const [hub, address, reason] of cases) {
      await expect(moveShopToHub(ctx, { address, setupCode: "x" }, hub.make)).rejects.toMatchObject(
        { reason },
      );
    }
    expect(await hubConnection(ctx.db)).toBeNull();
  });
});

describe("joining a hub", () => {
  it("pairs a new device from the QR link, trying each address, and takes the shop's catalog", async () => {
    const phone = await openDatabase(":memory:");
    const hub = fakeHub({ down: ["http://192.168.1.20:8080"] });
    const link =
      "openkedai://pair?c=K7QM2XPA&h=http%3A%2F%2F192.168.1.20%3A8080,http%3A%2F%2Fhub.local%3A8080";
    const connection = await joinHub(
      phone.db,
      phone.events,
      { address: "", code: link, deviceName: " Phone " },
      hub.make,
    );
    expect(connection.url).toBe("http://hub.local:8080");
    expect(hub.calls.find((c) => c.method === "pair")?.body).toEqual({
      code: "K7QM2XPA",
      deviceName: "Phone",
    });
    expect(hub.calls.find((c) => c.method === "catalog")?.token).toBe("t".repeat(43));
    expect(await getLocalSetting(phone.db, LOCAL_KEYS.deviceId)).toBe("phone-1");
    const joined = await loadPosContext(phone.db, phone.events, malaysia);
    expect(joined).toMatchObject({
      tenantId: ctx.tenantId,
      outletId: ctx.outletId,
      deviceId: "phone-1",
    });
    expect(
      (await loadCatalog(phone.db, { tenantId: ctx.tenantId, outletId: ctx.outletId })).products
        .length,
    ).toBeGreaterThan(0);
    phone.close();
  });

  it("joins by typed address and code, and refuses a device with its own sales", async () => {
    const phone = await openDatabase(":memory:");
    const hub = fakeHub();
    await joinHub(
      phone.db,
      phone.events,
      { address: "hub.local", code: "k7qm 2xpa", deviceName: "" },
      hub.make,
    );
    expect(hub.calls.find((c) => c.method === "pair")?.body).toEqual({
      code: "k7qm 2xpa",
      deviceName: "POS",
    });
    phone.close();

    await shop.events.append([
      ctx.createEvent(
        "shift.opened",
        { shiftId: "s1", number: 1, openingFloat: 0 as never },
        { staffId: "x" },
      ),
    ]);
    await expect(
      joinHub(
        shop.db,
        shop.events,
        { address: "hub.local", code: "K7QM2XPA", deviceName: "x" },
        hub.make,
      ),
    ).rejects.toMatchObject({ reason: "hasSales" });
    await expect(
      joinHub(
        (await openDatabase(":memory:")).db,
        (await openDatabase(":memory:")).events,
        { address: "", code: "x", deviceName: "x" },
        hub.make,
      ),
    ).rejects.toMatchObject({ reason: "address" });
  });

  it("passes errors that aren't the hub's through unchanged", async () => {
    const phone = await openDatabase(":memory:");
    const hub = fakeHub();
    const broken: ClientFactory = (url, token) => ({
      ...hub.make(url, token),
      catalog: async () => {
        throw new Error("Sync operation timeout");
      },
    });
    const failure = await joinHub(
      phone.db,
      phone.events,
      { address: "hub.local", code: "K7QM2XPA", deviceName: "x" },
      broken,
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(HubSetupError);
    phone.close();
  });

  it("makes pairing codes that list the address this device uses first", async () => {
    const hub = fakeHub();
    const pairing = await createPairing(
      { url: "http://hub.local:8080", token: "tok", name: "Kedai hub" },
      hub.make,
    );
    expect(pairing.addresses).toEqual(["http://hub.local:8080", "http://10.0.0.5:8080"]);
    expect(pairing.link).toBe(
      "openkedai://pair?c=K7QM2XPA&h=http%3A%2F%2Fhub.local%3A8080,http%3A%2F%2F10.0.0.5%3A8080",
    );
    await expect(
      createPairing(
        { url: "http://x:8080", token: "t", name: "x" },
        fakeHub({ down: ["http://x:8080"] }).make,
      ),
    ).rejects.toMatchObject({ reason: "unreachable" });
  });
});

describe("after joining", () => {
  const connected = () => ({
    url: "http://192.168.1.20:8080",
    token: "t".repeat(43),
    name: "Kedai hub",
  });

  it("follows the hub to a new address once it knows this device, keeping the token", async () => {
    const hub = fakeHub();
    const moved = await changeHubAddress(ctx, connected(), "192.168.1.30", hub.make);
    expect(moved).toEqual({
      url: "http://192.168.1.30:8080",
      token: "t".repeat(43),
      name: "Kedai hub (moved)",
      features: [...HUB_FEATURES],
    });
    // The hub proves it holds this device's token before the token is sent to it (ADR 0022).
    expect(hub.calls.map((call) => call.method)).toEqual(["info", "prove", "me"]);
    expect(hub.calls[1]?.token).toBeUndefined();
    expect(hub.calls[2]?.token).toBe("t".repeat(43));
    expect(await getLocalSetting(ctx.db, "hub.url")).toBe("http://192.168.1.30:8080");
    expect(await getLocalSetting(ctx.db, "hub.name")).toBe("Kedai hub (moved)");
  });

  it("refuses an address whose hub doesn't know this device", async () => {
    const other = fakeHub({ me: { tenantId: "another-shop", deviceId: ctx.deviceId } });
    const wrongShop = await changeHubAddress(ctx, connected(), "10.0.0.9", other.make).catch(
      (e) => e,
    );
    expect(wrongShop).toBeInstanceOf(HubSetupError);
    expect((wrongShop as HubSetupError).reason).toBe("notThisHub");

    const stranger = fakeHub({
      refuse: new HubError("unauthorized", "This device isn't paired with this hub"),
    });
    const refused = await changeHubAddress(ctx, connected(), "10.0.0.9", stranger.make).catch(
      (e) => e,
    );
    expect((refused as HubSetupError).reason).toBe("notThisHub");
    expect(await getLocalSetting(ctx.db, "hub.url")).toBeUndefined();

    const down = fakeHub({ down: ["http://10.0.0.9:8080"] });
    const unreachable = await changeHubAddress(ctx, connected(), "10.0.0.9", down.make).catch(
      (e) => e,
    );
    expect((unreachable as HubSetupError).reason).toBe("unreachable");
  });

  it("never sends the token to a hub that can't prove it holds it, or is another hub", async () => {
    const impostor = fakeHub({ holds: "someone else's token" });
    const fooled = await changeHubAddress(ctx, connected(), "10.0.0.9", impostor.make).catch(
      (e) => e,
    );
    expect((fooled as HubSetupError).reason).toBe("notThisHub");
    expect(impostor.calls.some((call) => call.token)).toBe(false);

    // A device that knows its hub's id only moves to a hub with the same id.
    const known = { ...connected(), hubId: "hub-a" };
    const other = fakeHub({ hubId: "hub-b" });
    const refused = await changeHubAddress(ctx, known, "10.0.0.9", other.make).catch((e) => e);
    expect((refused as HubSetupError).reason).toBe("notThisHub");
    expect(other.calls.some((call) => call.token)).toBe(false);
    expect(await getLocalSetting(ctx.db, "hub.url")).toBeUndefined();

    const same = fakeHub();
    const moved = await changeHubAddress(ctx, known, "10.0.0.9", same.make);
    expect(moved).toMatchObject({ url: "http://10.0.0.9:8080", hubId: "hub-a" });
  });

  it("pairs a removed device again with a new code, keeping its id", async () => {
    const hub = fakeHub();
    const back = await rejoinHub(
      ctx,
      connected(),
      "openkedai://pair?c=K7QM2XPA&h=http%3A%2F%2F10.0.0.5%3A8080",
      hub.make,
    );
    expect(back).toEqual({
      url: "http://192.168.1.20:8080",
      token: "n".repeat(43),
      name: "Kedai hub",
      hubId: "hub-a",
      features: [...HUB_FEATURES],
    });
    expect(hub.calls.find((call) => call.method === "rejoin")?.body).toEqual({
      code: "K7QM2XPA",
      deviceId: ctx.deviceId,
    });
    expect(await getLocalSetting(ctx.db, "hub.token")).toBe("n".repeat(43));

    const wrong = fakeHub({ refuse: new HubError("unauthorized", "That pairing code is wrong") });
    const error = await rejoinHub(ctx, connected(), "WRNG-CODE", wrong.make).catch((e) => e);
    expect((error as HubSetupError).reason).toBe("code");
    expect(wrong.calls.filter((call) => call.method === "rejoin")).toHaveLength(1);
  });

  it("lists and removes the shop's devices, and makes back office codes", async () => {
    const hub = fakeHub();
    expect((await shopDevices(connected(), hub.make)).map((d) => d.code)).toEqual(["T1", "T2"]);
    const after = await removeShopDevice(connected(), "phone-1", hub.make);
    expect(after[1]?.removedAt).toBe("2026-10-28T05:00:00Z");
    expect(await backOfficeCode(connected(), "staff-1", hub.make)).toEqual({
      code: "SIGN-1NAB",
      expiresAt: "2026-10-28T05:30:00Z",
      address: "http://192.168.1.20:8080",
    });
    const refusing = fakeHub({ refuse: new HubError("rejected", "A device can't remove itself") });
    const error = await removeShopDevice(connected(), ctx.deviceId, refusing.make).catch((e) => e);
    expect((error as HubSetupError).reason).toBe("refused");
    await expect(shopDevices(connected(), refusing.make)).rejects.toThrow(HubSetupError);
    await expect(backOfficeCode(connected(), "x", refusing.make)).rejects.toThrow(HubSetupError);
  });
});
