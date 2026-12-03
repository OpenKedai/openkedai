/**
 * Stress test (M9): a real hub and 3 devices sell 200 orders over 30 minutes, while the
 * network between them is cut for 5 minutes and the hub is killed (SIGKILL) and restarted
 * once. It passes when the hub ends with exactly 200 orders, no duplicates, totals that match
 * a replay of its log with `core`, and every device holding the same orders. About a third of
 * the sales also sell bananas by weight (ADR 0039), which must reach the hub with their unit.
 * Stock (ADR 0040): the first device receives stock at the start, and at the end every device's
 * stock levels and the hub's must equal a replay of the hub's log.
 *
 *   pnpm build && pnpm stress                        # 30 minutes, the full run
 *   pnpm stress --minutes 6                          # the same, 5 times faster
 *   pnpm stress --orders 200 --devices 3 --seed 7
 *
 * The cut starts at a third of the run and lasts a sixth of it; the hub is killed at two
 * thirds. Devices sell throughout, offline when they must.
 */
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type AnyEvent,
  type Event,
  isStockEvent,
  type OrderEvent,
  orderBill,
  orderStockRows,
  replayOrder,
  stockEventRows,
  stockLevelsOf,
} from "@openkedai/core";
import { createStockProjector, stockLevels } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { random, type Sale, SimDevice } from "./sim/device";
import { freePort, nodeHub } from "./sim/hub";
import { networkProxy } from "./sim/proxy";

const { values } = parseArgs({
  options: {
    minutes: { type: "string", default: "30" },
    orders: { type: "string", default: "200" },
    devices: { type: "string", default: "3" },
    seed: { type: "string", default: "1" },
  },
});
const minutes = Number(values.minutes);
const orders = Number(values.orders);
const deviceCount = Number(values.devices);
const runMs = minutes * 60_000;
const SETUP_CODE = "STRS-TEST";

const dir = mkdtempSync(join(tmpdir(), "openkedai-stress-"));
const dataDir = join(dir, "hub-data");
mkdirSync(dataDir);
const started = Date.now();
const log = (message: string) =>
  console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(5)}s] ${message}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const hubPort = await freePort();
const network = await networkProxy({ host: "127.0.0.1", port: hubPort });
const hub = nodeHub({
  dataDir,
  port: hubPort,
  logFile: join(dir, "hub.log"),
  // Devices reach the hub through the proxy, so pairing codes carry its address.
  env: { OPENKEDAI_SETUP_CODE: SETUP_CODE, OPENKEDAI_PUBLIC_URL: network.url },
});
await hub.start();
log(`hub on :${hubPort}, devices through ${network.url}, files in ${dir}`);

const devices: SimDevice[] = [await SimDevice.first(dir, network.url, SETUP_CODE)];
for (let n = 2; n <= deviceCount; n++)
  devices.push(await SimDevice.join(dir, `pos-${n}`, devices[0] as SimDevice));
for (const device of devices) {
  device.startSync();
  await device.openShiftIfNeeded();
}
await (devices[0] as SimDevice).receiveAll(500);
log(`${devices.length} devices paired; selling ${orders} orders over ${minutes} minutes`);

// The disruptions, at fixed points of the run.
const cutAt = runMs / 3;
const cutFor = runMs / 6;
const killAt = (runMs * 2) / 3;
const disruptions = (async () => {
  await sleep(cutAt);
  network.cut();
  log(`network cut for ${(cutFor / 60_000).toFixed(1)} minutes`);
  await sleep(cutFor);
  network.restore();
  log("network back");
  await sleep(killAt - cutAt - cutFor);
  await hub.stop("SIGKILL");
  log("hub killed (SIGKILL)");
  await sleep(3000);
  await hub.start();
  log("hub restarted");
})();

// Each device sells its share, evenly spread over the run.
const rng = random(Number(values.seed));
const sales: Sale[] = [];
await Promise.all(
  devices.map(async (device, index) => {
    const share = Math.floor(orders / devices.length) + (index < orders % devices.length ? 1 : 0);
    const gap = runMs / share;
    await sleep((gap * index) / devices.length);
    for (let n = 0; n < share; n++) {
      sales.push(await device.sell(rng, undefined, { weighed: rng.next() < 0.3 }));
      if (sales.length % 25 === 0) log(`${sales.length} orders sold`);
      await sleep(gap);
    }
  }),
);
await disruptions;
log(`all ${sales.length} orders sold; waiting for every device to catch up`);

// Everything sent, and every device holding everyone's orders.
const deadline = Date.now() + 5 * 60_000;
for (;;) {
  for (const device of devices) device.kick();
  const pending = await Promise.all(devices.map((device) => device.pending()));
  const held = await Promise.all(devices.map((device) => device.allEvents()));
  const counts = held.map((events) => events.length);
  if (pending.every((n) => n === 0) && counts.every((n) => n === counts[0])) break;
  if (Date.now() > deadline)
    throw new Error(`Devices didn't converge: pending ${pending}, events ${counts}`);
  await sleep(1000);
}
const deviceViews = await Promise.all(devices.map((device) => device.allEvents()));
const deviceStock = await Promise.all(devices.map((device) => device.stockLevels()));
for (const device of devices) await device.close();
await hub.stop("SIGTERM");
await network.close();
log("devices converged; checking the hub's log");

// The hub's own log, read straight from its file.
const tenantId = devices[0]?.ctx.tenantId ?? "";
const shop = await openDatabase(join(dataDir, "tenants", tenantId, "shop.sqlite"));
const hubEvents: AnyEvent[] = [];
for (let cursor = 0; ; ) {
  const page = await shop.events.since(cursor, 1000);
  if (page.events.length === 0) break;
  hubEvents.push(...page.events);
  cursor = page.cursor;
}
// The hub's own stock projection, carried on from where the hub left it (it was killed once).
const hubStockRun = await createStockProjector(shop.db, shop.events).catchUp();
const outletId = devices[0]?.ctx.outletId ?? "";
const hubStock = await stockLevels(shop.db, { tenantId, outletId });
shop.close();

const problems: string[] = [];
const byOrder = new Map<string, Event[]>();
const seqs = new Set<string>();
const ownEvents = new Map<string, number>();
for (const event of hubEvents) {
  ownEvents.set(event.deviceId, (ownEvents.get(event.deviceId) ?? 0) + 1);
  const key = `${event.deviceId}#${event.deviceSeq}`;
  if (seqs.has(key)) problems.push(`duplicate device sequence ${key}`);
  seqs.add(key);
  if ("orderId" in event && event.orderId) {
    byOrder.set(event.orderId, [...(byOrder.get(event.orderId) ?? []), event as Event]);
  }
}
let closedOrders = 0;
let replayedTotal = 0;
let replayedCollected = 0;
for (const [orderId, events] of byOrder) {
  const closes = events.filter((event) => event.type === "order.closed").length;
  if (closes > 1) problems.push(`order ${orderId} closed ${closes} times`);
  const order = replayOrder(events as Parameters<typeof replayOrder>[0]);
  if (order?.status === "closed") closedOrders += 1;
  if (order) {
    replayedTotal += orderBill(order).total;
    replayedCollected += order.payments.reduce((sum, p) => sum + p.amount, 0);
  }
}
// Weighed lines (ADR 0039) arrive with their unit, or the replayed totals above would differ.
const weighedOnHub = hubEvents.filter(
  (event) =>
    event.type === "order.item_added" &&
    (event.payload as { unit?: string }).unit === "kg" &&
    event.schemaVersion === 2,
).length;
const weighedSold = sales.filter((sale) => sale.weighed !== undefined).length;
if (weighedOnHub !== weighedSold) {
  problems.push(`weighed lines differ: hub ${weighedOnHub}, devices ${weighedSold}`);
}
if (weighedSold === 0) problems.push("no weighed sales were made");
const soldTotal = sales.reduce((sum, sale) => sum + sale.total, 0);
const soldCollected = sales.reduce((sum, sale) => sum + sale.collected, 0);
if (closedOrders !== orders)
  problems.push(`the hub has ${closedOrders} closed orders, not ${orders}`);
if (byOrder.size !== orders) problems.push(`the hub has ${byOrder.size} orders, not ${orders}`);
if (replayedTotal !== soldTotal)
  problems.push(`totals differ: hub ${replayedTotal}, devices ${soldTotal}`);
if (replayedCollected !== soldCollected) {
  problems.push(`payments differ: hub ${replayedCollected}, devices ${soldCollected}`);
}
// Stock (ADR 0040): a replay of the hub's log with core alone is the reference.
const replayedStock = new Map<string, number>();
{
  const rows = hubEvents.filter(isStockEvent).flatMap(stockEventRows);
  for (const events of byOrder.values()) {
    const order = replayOrder(events as OrderEvent[]);
    if (order) rows.push(...orderStockRows(order));
  }
  for (const [key, onHand] of stockLevelsOf(rows)) {
    if (onHand !== 0) replayedStock.set(key.split("\0")[1] as string, onHand);
  }
}
const nonZero = (levels: Map<string, number>) =>
  JSON.stringify([...levels].filter(([, onHand]) => onHand !== 0).sort());
const stockMoved = [...replayedStock.values()].reduce((sum, n) => sum + n, 0);
if (replayedStock.size === 0) problems.push("no stock was counted");
if (nonZero(hubStock) !== nonZero(replayedStock))
  problems.push("the hub's stock differs from a replay");
for (const [index, levels] of deviceStock.entries()) {
  if (nonZero(levels) !== nonZero(replayedStock)) {
    problems.push(`${devices[index]?.name}: stock differs from a replay of the hub's log`);
  }
}
const hubIds = new Set(hubEvents.map((event) => event.id));
for (const [index, view] of deviceViews.entries()) {
  const ids = new Set(view.map((event) => event.id));
  const missing = [...hubIds].filter((id) => !ids.has(id)).length;
  const extra = [...ids].filter((id) => !hubIds.has(id)).length;
  if (missing || extra)
    problems.push(`${devices[index]?.name}: ${missing} events missing, ${extra} not on the hub`);
}

const rm = (sen: number) => `RM${(sen / 100).toFixed(2)}`;
console.log(`
Stress test: ${devices.length} devices, ${orders} orders, ${minutes} minutes, network cut ${(cutFor / 60_000).toFixed(1)} min, hub killed once
  orders on the hub      ${closedOrders} closed of ${byOrder.size}
  weighed lines          ${weighedOnHub} on the hub, ${weighedSold} sold (ADR 0039)
  stock                  ${replayedStock.size} products, ${stockMoved / 1000} on hand in all; hub and ${deviceStock.length} devices ${problems.some((p) => p.includes("stock")) ? "DIFFER" : "agree with a replay"} (ADR 0040; the hub's projection caught up ${hubStockRun.processed} events after it stopped)
  events on the hub      ${hubEvents.length} (${[...ownEvents.values()].join(" + ")} by device)
  totals                 sold ${rm(soldTotal)}, replayed from the hub's log ${rm(replayedTotal)}
  payments               taken ${rm(soldCollected)}, replayed ${rm(replayedCollected)}
  bytes through network  ${network.bytes.up} up, ${network.bytes.down} down (${Math.round((network.bytes.up + network.bytes.down) / orders)} per order)
  result                 ${problems.length === 0 ? "PASS" : `FAIL\n    ${problems.join("\n    ")}`}
`);
process.exit(problems.length === 0 ? 0 : 1);
