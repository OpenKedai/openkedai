import { join } from "node:path";
import { createHubClient } from "@openkedai/api-client";
import { sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import {
  createDevice,
  createOutlet,
  createStaff,
  exportCatalogRows,
  saveCategory,
  saveProduct,
} from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { createEventFactory } from "@openkedai/events";
import { type Credentials, type HubApi, SyncEngine } from "@openkedai/sync";
import { buildApp } from "../app";
import { Accounts, newAttemptLimiter, setUpBackOffice, signedIn } from "../backoffice";
import { setUpGuest } from "../guest";
import { setUpPlugins } from "../plugins";
import { tempDir } from "../plugins/kernel.testkit";
import { createFileTenantSpace } from "../tenants";
import { HubRegistry, hubGuard, setUpHub } from "./index";

export const SETUP_CODE = "K7QM-2XPA";

/** A real hub on a local port, with its data in `dataDir`, so it can be restarted. */
export async function startHub(
  dataDir = tempDir(),
  port = 0,
  builtIn: Parameters<typeof setUpPlugins>[1]["builtIn"] = [],
  /** Advertise over mDNS and listen on every interface, for the real-network test. */
  network: { mdns: boolean; host: string } = { mdns: false, host: "127.0.0.1" },
  /**
   * QR ordering (ADR 0028): the hub's public addresses, and a clock for its limits. Payments
   * (ADR 0027): how long the hub waits for a provider.
   */
  guestOptions: {
    publicUrls?: string[];
    clock?: () => number;
    now?: () => Date;
    trustProxy?: boolean;
    paymentTimeoutMs?: number;
  } = {},
) {
  const app = buildApp({ logger: false, trustProxy: guestOptions.trustProxy ?? false });
  const registry = new HubRegistry(join(dataDir, "hub.sqlite"));
  const tenants = createFileTenantSpace(dataDir);
  const config = {
    pluginsDir: join(dataDir, "plugins"),
    plugins: [],
    pluginsDisabled: [],
    hubName: "Test hub",
    setupCode: SETUP_CODE,
    mdns: network.mdns,
    publicUrls: guestOptions.publicUrls ?? [],
    sourceUrl: "https://example.com/openkedai",
    port,
    dataDir,
  };
  const accounts = new Accounts(registry.sqlite);
  const now = () => new Date();
  const guard = hubGuard(registry, async (request) => {
    const who = await signedIn(request, { accounts, tenants, now });
    return who && { tenantId: who.tenant.id };
  });
  const kernel = await setUpPlugins(app, { config, tenants, guard, builtIn });
  const live = await setUpHub(app, {
    config,
    registry,
    tenants,
    kernel,
    serverVersion: "test",
    ...(guestOptions.paymentTimeoutMs !== undefined && {
      paymentTimeoutMs: guestOptions.paymentTimeoutMs,
    }),
  });
  setUpBackOffice(app, {
    config,
    registry,
    accounts,
    tenants,
    kernel,
    live,
    pack: malaysia,
    now,
    attempts: newAttemptLimiter(),
  });
  const guest = setUpGuest(app, {
    config,
    registry,
    accounts,
    tenants,
    kernel,
    live,
    pack: malaysia,
    now: guestOptions.now ?? now,
    ...(guestOptions.clock && { clock: guestOptions.clock }),
  });
  app.addHook("onClose", async () => {
    await tenants.close();
    registry.close();
  });
  await app.listen({ host: network.host, port });
  const address = app.server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    app,
    dataDir,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    registry,
    accounts,
    kernel,
    tenants,
    guest,
  };
}

export type Device = Awaited<ReturnType<typeof newDevice>>;

/** A POS device's database, either a set-up single-device shop or an empty one waiting to join. */
export async function newDevice(options: { shop?: { tenantId: string; outletId: string } } = {}) {
  const open: OpenDatabase = await openDatabase(":memory:");
  let identity: { tenantId: string; outletId: string; deviceId: string; code: string } | undefined;
  if (options.shop) {
    const scope = options.shop;
    await createOutlet(open.db, {
      id: scope.outletId,
      tenantId: scope.tenantId,
      code: "KL1",
      name: "Kedai",
      country: "MY",
    });
    const categoryId = await saveCategory(open.db, scope, { name: "Food" });
    await saveProduct(open.db, scope, {
      categoryId,
      name: "Nasi lemak",
      price: 1290,
      taxCode: "SR6",
    });
    await createStaff(open.db, scope, { name: "Aminah", role: "owner", pin: "1234" });
    const device = await createDevice(open.db, { ...scope, code: "T1", name: "Counter" });
    identity = { ...scope, deviceId: device.id, code: device.code };
  }
  let engine: SyncEngine | undefined;
  const changes: string[] = [];
  let guestNotices = 0;

  const device = {
    open,
    get identity() {
      if (!identity) throw new Error("Not set up");
      return identity;
    },
    get engine() {
      if (!engine) throw new Error("Not connected");
      return engine;
    },
    changes,
    /** How many times the hub said QR orders changed (ADR 0028). */
    get guestNotices() {
      return guestNotices;
    },
    /** The claim request this device would send to move its shop to a hub. */
    async claimRequest(setupCode = SETUP_CODE) {
      const { tenantId, outletId, deviceId, code } = device.identity;
      return {
        setupCode,
        tenantId,
        outletId,
        device: { id: deviceId, code, name: "Counter" },
        catalog: await exportCatalogRows(open.db, tenantId),
      };
    },
    /**
     * Pairs the device with a hub and starts syncing; `backoff` as in `SyncEngineOptions`.
     * `wrap` can stand between the engine and the hub, to act at an exact point of a sync.
     */
    connect(
      url: string,
      credentials: Credentials,
      backoff: (failures: number) => number = () => 30,
      wrap: (api: HubApi) => HubApi = (api) => api,
    ) {
      identity = {
        tenantId: credentials.tenantId,
        outletId: credentials.outletId,
        deviceId: credentials.deviceId,
        code: credentials.deviceCode,
      };
      engine = new SyncEngine({
        db: open.db,
        events: open.events,
        tenantId: credentials.tenantId,
        deviceId: credentials.deviceId,
        api: wrap(
          createHubClient({ baseUrl: url, token: credentials.deviceToken, timeoutMs: 2000 }),
        ),
        backoff,
        onGuest: () => {
          guestNotices += 1;
        },
        onChange: (change) =>
          changes.push(
            Object.entries(change)
              .filter(([, v]) => v)
              .map(([k]) => k)
              .join("+"),
          ),
      });
      engine.start();
      return engine;
    },
    /** Rings up and pays one order, as the POS would, and returns its id. */
    async sell(orderId: string, amount = 1290) {
      const { tenantId, outletId, deviceId } = device.identity;
      let seq = await open.events.lastDeviceSeq(deviceId);
      const create = createEventFactory({
        tenantId,
        outletId,
        deviceId,
        nextDeviceSeq: () => ++seq,
      });
      const meta = { staffId: "staff-1", orderId };
      const events = [
        create(
          "order.opened",
          {
            channel: "takeaway",
            pricing: "inclusive",
            serviceChargeBasisPoints: 0,
            serviceChargeBase: "before_tax",
          },
          meta,
        ),
        create(
          "order.payment_recorded",
          { paymentId: `${orderId}-p`, method: "cash", amount: sen(amount), rounding: sen(0) },
          meta,
        ),
        create("order.closed", { receiptNumber: `KL1-${device.identity.code}-${orderId}` }, meta),
      ];
      await open.events.append(events);
      engine?.kick();
      return events;
    },
    async orderEventCount(orderId: string) {
      return (await open.events.forOrder(orderId)).length;
    },
    async close() {
      await engine?.stop();
      open.close();
    },
  };
  return device;
}

/** Polls until `check` passes (the hub and devices talk asynchronously). */
export async function eventually(
  check: () => Promise<boolean> | boolean,
  ms = 5000,
): Promise<void> {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error("Timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
