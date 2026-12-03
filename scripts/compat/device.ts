/**
 * The device side of the release compatibility test (ADR 0036): POS devices without a screen
 * (scripts/sim/device.ts, on this checkout's apps/pos/src/pos, api-client and sync engine),
 * driven one command at a time by `scripts/compat.ts`, which may come from a newer release.
 *
 * Contract 3. Run from a checkout's root as `tsx scripts/compat/device.ts`. It prints one hello
 * line, then answers each request line on stdin with one line on stdout, all JSON:
 *
 *   hello     {"hello":"openkedai-compat-device","contract":3}
 *   request   {"id":1,"cmd":"first","device":"counter","dir":"/tmp/x","hub":"http://…","setupCode":"…"}
 *   answer    {"id":1,"ok":true,…} or {"id":1,"ok":false,"error":"…","diagnosis":["…"]}
 *
 * Commands (each names a `device`, except `close`):
 *   first        {dir, hub, setupCode}  set up a shop (sample menu, owner PIN 1234) and move it
 *                                       to the hub → {deviceId, tenantId}
 *   join         {by, dir?}             pair with a code made by device `by` (in its folder
 *                                       unless `dir` is given) → {deviceId}
 *   startSync                           start the sync engine, as the app does once paired
 *   openShift                           open a shift (float RM200) unless one is open
 *   sell         {count, seed, channel?, weighed?} ring up and pay `count` orders, on `channel`
 *                                       if given (a sales channel, e.g. "retail"), each with a
 *                                       line sold by weight too when `weighed` is true (contract
 *                                       2, ADR 0039; an older copy ignores it) → {sales:
 *                                       [{orderId, total, collected}]} (amounts in sen)
 *   sync         {timeoutMs?}           wait for a whole sync that starts now, with nothing left
 *                                       to send → {status}; fails with the sync error
 *   editProduct                         rename and reprice the first product → {productId, name,
 *                                       price}
 *   receiveStock {productId?, quantity}  receive `quantity` pieces of a product (the first by
 *                                       default) as a `stock.received` event (contract 3, ADR
 *                                       0040) → {productId}
 *   state                               → {deviceId, events: [ids], closedOrders: [order ids],
 *                                       catalogRevision, products: {id: {name, price}}, status,
 *                                       stock: {productId: thousandths on hand} (contract 3)}
 *   hub                                 the hub's log and catalog, read with this device's client
 *                                       → {events: [ids], catalogRevision}
 *   close                               stop syncing, close the databases and exit
 *
 * A newer release's test drives an older release's copy of this file, so the contract only
 * grows: new commands and new optional fields, with `contract` raised when commands are added.
 * Nothing here may be renamed or removed.
 */
import { createInterface } from "node:readline";
import type { SalesChannel } from "@openkedai/core";
import { getLocalSetting, loadCatalog, saveProduct } from "@openkedai/db";
import * as sync from "@openkedai/sync";
import { scopeOf } from "../../apps/pos/src/pos/context";
import { defaultClient } from "../../apps/pos/src/pos/hub";
import { random, type Sale, SimDevice } from "../sim/device";

/** 2: `sell` takes `weighed` (ADR 0039). 3: `receiveStock`, and `state` has `stock` (ADR 0040). */
const CONTRACT = 3;

type Request = { id: number; cmd: string; device?: string; [key: string]: unknown };

// Answers go to stdout, so anything else printing there would break the protocol.
const write = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);
console.log = console.error;
console.info = console.error;
console.debug = console.error;

/** The last JSON answer for each hub endpoint, to say why one couldn't be read. */
const answers = new Map<string, unknown>();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const response = await realFetch(input, init);
  const url = new URL(String(input));
  const key = `${init?.method ?? "GET"} ${url.pathname}`;
  try {
    answers.set(key, await response.clone().json());
  } catch {
    // not JSON
  }
  return response;
};

/** Which schema of this release's `@openkedai/sync` reads each answer. */
const schemaFor: Record<string, string> = {
  "GET /api/hub": "hubInfoSchema",
  "POST /api/hub/claim": "credentialsSchema",
  "POST /api/devices/pair": "credentialsSchema",
  "POST /api/pairing": "pairingCodeSchema",
  "GET /api/catalog": "catalogSnapshotSchema",
  "POST /api/catalog": "catalogPushResultSchema",
  "GET /api/events": "pullResultSchema",
  "POST /api/events": "pushResultSchema",
};

type Issue = { code?: string; path?: PropertyKey[]; keys?: string[]; message?: string };
type Schema = { safeParse(value: unknown): { success: boolean; error?: { issues: Issue[] } } };

/** The hub answers this release's own schemas refuse, and why. */
function diagnose(): string[] {
  const found: string[] = [];
  for (const [endpoint, body] of answers) {
    const name = schemaFor[endpoint];
    const schema = name ? (sync as unknown as Record<string, Schema | undefined>)[name] : undefined;
    if (!schema?.safeParse) continue;
    const parsed = schema.safeParse(body);
    for (const issue of parsed.success ? [] : (parsed.error?.issues ?? []).slice(0, 10)) {
      const path = (issue.path ?? []).map(String).join(".") || "(top)";
      const keys = issue.keys ? ` [${issue.keys.join(", ")}]` : "";
      found.push(`${endpoint} (${name}): ${issue.code} at ${path}${keys}: ${issue.message}`);
    }
  }
  return found;
}

const devices = new Map<string, SimDevice>();
/** Each device's folder: one SQLite file per device. */
const dirs = new Map<string, string>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function device(name: unknown): SimDevice {
  const found = devices.get(String(name));
  if (!found) throw new Error(`No device named ${String(name)}`);
  return found;
}

async function syncNow(sim: SimDevice, timeoutMs: number) {
  const before = sim.status?.lastSyncAt;
  const until = Date.now() + timeoutMs;
  sim.kick();
  for (;;) {
    const status = sim.status;
    if (status?.state === "error" || status?.stoppedBy) {
      throw new Error(`Sync failed: ${status.error ?? status.stoppedBy}`);
    }
    if (status?.state === "idle" && status.lastSyncAt !== before && (await sim.pending()) === 0) {
      return status;
    }
    if (Date.now() > until) {
      const why = status?.error ? `: ${status.error}` : "";
      throw new Error(
        `No whole sync within ${timeoutMs} ms (${status?.state ?? "not started"}${why})`,
      );
    }
    await sleep(50);
  }
}

async function allIds(sim: SimDevice) {
  const events = await sim.allEvents();
  return {
    events: events.map((event) => event.id).sort(),
    closedOrders: events
      .filter((event) => event.type === "order.closed")
      .map((event) => (event as { orderId?: string }).orderId ?? "")
      .sort(),
  };
}

async function run(request: Request): Promise<Record<string, unknown>> {
  switch (request.cmd) {
    case "first": {
      const name = String(request.device);
      const sim = await SimDevice.first(
        String(request.dir),
        String(request.hub),
        String(request.setupCode),
      );
      devices.set(name, sim);
      dirs.set(name, String(request.dir));
      return { deviceId: sim.deviceId, tenantId: sim.ctx.tenantId };
    }
    case "join": {
      const by = device(request.by);
      const name = String(request.device);
      const dir = String(request.dir ?? dirs.get(String(request.by)));
      const sim = await SimDevice.join(dir, name, by);
      devices.set(name, sim);
      dirs.set(name, dir);
      return { deviceId: sim.deviceId };
    }
    case "startSync":
      device(request.device).startSync();
      return {};
    case "openShift":
      await device(request.device).openShiftIfNeeded();
      return {};
    case "sell": {
      const sim = device(request.device);
      const rng = random(Number(request.seed ?? 1));
      const sales: Sale[] = [];
      const channel = request.channel as SalesChannel | undefined;
      const weighed = request.weighed === true;
      for (let n = 0; n < Number(request.count ?? 1); n++) {
        sales.push(await sim.sell(rng, channel, { weighed }));
      }
      return {
        sales: sales.map(({ orderId, total, collected }) => ({ orderId, total, collected })),
      };
    }
    case "sync": {
      const status = await syncNow(device(request.device), Number(request.timeoutMs ?? 20_000));
      return { status };
    }
    case "editProduct": {
      const sim = device(request.device);
      const { products } = await loadCatalog(sim.ctx.db, scopeOf(sim.ctx));
      const product = products[0];
      if (!product) throw new Error("The catalog has no products");
      const name = `${product.name} (changed)`;
      const price = product.price + 10;
      await saveProduct(sim.ctx.db, scopeOf(sim.ctx), {
        id: product.id,
        categoryId: product.categoryId,
        name,
        price,
        taxCode: product.taxCode,
        serviceCharge: product.serviceCharge,
        sendToKitchen: product.sendToKitchen,
        sortOrder: product.sortOrder,
      });
      sim.kick();
      return { productId: product.id, name, price };
    }
    case "receiveStock": {
      const sim = device(request.device);
      const { products } = await loadCatalog(sim.ctx.db, scopeOf(sim.ctx));
      const productId = String(request.productId ?? products[0]?.id ?? "");
      if (!productId) throw new Error("The catalog has no products");
      await sim.receive(productId, Number(request.quantity ?? 10) * 1000);
      return { productId };
    }
    case "state": {
      const sim = device(request.device);
      const { products } = await loadCatalog(sim.ctx.db, scopeOf(sim.ctx));
      const revision = await getLocalSetting(sim.ctx.db, sync.SYNC_KEYS.catalogRevision);
      return {
        deviceId: sim.deviceId,
        ...(await allIds(sim)),
        catalogRevision: revision === null || revision === undefined ? null : Number(revision),
        products: Object.fromEntries(products.map((p) => [p.id, { name: p.name, price: p.price }])),
        status: sim.status ?? null,
        stock: Object.fromEntries(await sim.stockLevels()),
      };
    }
    case "hub": {
      const sim = device(request.device);
      const client = defaultClient(sim.connection.url, sim.connection.token);
      const ids: string[] = [];
      for (let after = 0; ; ) {
        const page = await client.pullEvents(after, 500);
        ids.push(...page.events.map((event) => (event as { id: string }).id));
        after = page.cursor;
        if (!page.more) break;
      }
      const catalog = await client.catalog();
      return { events: ids.sort(), catalogRevision: catalog.revision };
    }
    case "close":
      for (const sim of devices.values()) await sim.close();
      devices.clear();
      return {};
    default:
      throw new Error(`Unknown command ${request.cmd} (contract ${CONTRACT})`);
  }
}

write({ hello: "openkedai-compat-device", contract: CONTRACT });
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  let request: Request;
  try {
    request = JSON.parse(line);
  } catch {
    write({ id: null, ok: false, error: "Not JSON" });
    continue;
  }
  try {
    write({ id: request.id, ok: true, ...(await run(request)) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const diagnosis = diagnose();
    write({
      id: request.id,
      ok: false,
      error: message,
      ...(diagnosis.length > 0 && { diagnosis }),
    });
  }
  if (request.cmd === "close") break;
}
process.exit(0);
