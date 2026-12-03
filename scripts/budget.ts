/**
 * Resource budget check (M9; ADR 0012, ADR 0023). Measures a real hub and fails
 * when any target is missed:
 *
 *   image size        under 200 MB compressed (with --image)
 *   cold start        under 3 s from start to /health OK
 *   idle memory       under 150 MB resident
 *   idle CPU          near zero: under 1% of one core over 30 s
 *   busy memory       under 256 MB with 3 devices selling --orders orders over --minutes
 *                     (default 200 in 2 minutes: 30 times a busy shop's 200 an hour)
 *   bytes per order   under 5 KB sent by devices per order, gzip batches included
 *   catalog download  under 400 KB gzip for 2,000 products with a SKU and a barcode each,
 *                     imported through the back office (ADR 0038)
 *   catalog apply     under 3 s for a new device to pair, download and apply that catalog on
 *                     Node, and under 1 s to apply it again after one product changed
 *   stock (ADR 0040)  in process: the first pass over 20,000 orders × 3 lines under 20 s, a
 *                     sale's catch-up under 50 ms, a start with nothing new under 20 ms
 *                     (scripts/sim/stock-budget.ts); the busy outlet above runs the hub's
 *                     stock projector after every push
 *
 *   pnpm build && pnpm budget                      # the built server, run with node
 *   pnpm budget --image ghcr.io/openkedai/openkedai:0.9.0   # the Docker image
 *   pnpm budget --json budget.json                 # also write the results
 */
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createGzip } from "node:zlib";
import { measureCatalog } from "./sim/catalog-budget";
import { random, SimDevice } from "./sim/device";
import { cpuSeconds, dockerHub, freePort, type HubRunner, nodeHub, rssMb } from "./sim/hub";
import { networkProxy } from "./sim/proxy";
import { measureStock } from "./sim/stock-budget";

const { values } = parseArgs({
  options: {
    image: { type: "string" },
    minutes: { type: "string", default: "2" },
    orders: { type: "string", default: "200" },
    json: { type: "string" },
  },
});
const minutes = Number(values.minutes);
const orders = Number(values.orders);
const SETUP_CODE = "BDGT-TEST";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Result = { measure: string; target: string; value: number; unit: string; pass: boolean };
const results: Result[] = [];
const record = (measure: string, value: number, limit: number, unit: string) =>
  results.push({ measure, target: `< ${limit} ${unit}`, value, unit, pass: value < limit });

/** `docker save | gzip`, counted: about what a registry stores and a pull downloads. */
async function compressedImageMb(image: string): Promise<number> {
  const save = spawn("docker", ["save", image], { stdio: ["ignore", "pipe", "inherit"] });
  const gzip = createGzip({ level: 6 });
  let bytes = 0;
  gzip.on("data", (chunk: Buffer) => {
    bytes += chunk.length;
  });
  save.stdout.pipe(gzip);
  await new Promise((resolve, reject) => {
    gzip.on("end", resolve);
    save.on("error", reject);
  });
  return bytes / 1024 / 1024;
}

const dir = mkdtempSync(join(tmpdir(), "openkedai-budget-"));
const hubPort = await freePort();
const network = await networkProxy({ host: "127.0.0.1", port: hubPort });
const env = { OPENKEDAI_SETUP_CODE: SETUP_CODE, OPENKEDAI_PUBLIC_URL: network.url };
const hub: HubRunner = values.image
  ? dockerHub({ image: values.image, volume: `openkedai-budget-${hubPort}`, port: hubPort, env })
  : nodeHub({ dataDir: join(dir, "data"), port: hubPort, env, logFile: join(dir, "hub.log") });

if (values.image)
  record("Image size (compressed)", await compressedImageMb(values.image), 200, "MB");

// Cold start, on an empty data folder.
record("Cold start to /health", (await hub.start()) / 1000, 3, "s");

// Idle: settle, then watch memory and CPU for 30 seconds with nothing connected. Loading the
// server bundle leaves about 60 MB of startup memory that V8 hands back on its own some 15–20 s
// after start, so the window opens after that: before, it caught the startup memory or not
// depending on the machine (144 MB here, 84 MB elsewhere, for the same build).
await sleep(30_000);
const pid = hub.pid();
const cpuBefore = cpuSeconds(pid);
let idlePeak = 0;
for (let n = 0; n < 30; n++) {
  idlePeak = Math.max(idlePeak, rssMb(pid));
  await sleep(1000);
}
const idleCpu = ((cpuSeconds(pid) - cpuBefore) / 30) * 100;
record("Memory at idle", idlePeak, 150, "MB");
record("CPU at idle", idleCpu, 1, "% of a core");

// Busy: three devices selling, the hub's memory sampled throughout.
const devices = [await SimDevice.first(dir, network.url, SETUP_CODE)];
for (const name of ["pos-2", "pos-3"])
  devices.push(await SimDevice.join(dir, name, devices[0] as SimDevice));
for (const device of devices) {
  device.startSync();
  await device.openShiftIfNeeded();
}
const upBefore = network.bytes.up;
let busyPeak = 0;
let selling = true;
const sampler = (async () => {
  while (selling) {
    busyPeak = Math.max(busyPeak, rssMb(pid));
    await sleep(250);
  }
})();
const rng = random(42);
const gap = (minutes * 60_000 * devices.length) / orders;
let sold = 0;
await Promise.all(
  devices.map(async (device, index) => {
    await sleep((gap * index) / devices.length);
    while (sold < orders) {
      sold += 1;
      // A third of the sales sell something by weight too (ADR 0039).
      await device.sell(rng, undefined, { weighed: rng.next() < 0.3 });
      await sleep(gap);
    }
  }),
);
for (let n = 0; n < 60 && (await Promise.all(devices.map((d) => d.pending()))).some(Boolean); n++) {
  await sleep(500);
}
selling = false;
await sampler;
record("Memory, busy outlet (3 devices)", busyPeak, 256, "MB");
record("Bytes sent per order", (network.bytes.up - upBefore) / orders / 1024, 5, "KB");

// A shop's catalog: 2,000 products imported in the back office, then a new device pairs.
const catalog = await measureCatalog({ dir, url: network.url, counter: devices[0] as SimDevice });
record("Catalog download, 2,000 products (gzip)", catalog.downloadKb, 400, "KB");
record("Catalog apply, new device", catalog.firstSeconds, 3, "s");
record("Catalog apply, one product changed", catalog.changeSeconds, 1, "s");

for (const device of devices) await device.close();
await hub.stop();
await network.close();

// Stock (ADR 0040), in this process, with the hub stopped so it doesn't share the machine.
const stock = await measureStock();
record("Stock first pass, 20,000 orders", stock.firstPassMs / 1000, 20, "s");
record("Stock catch-up after a sale", stock.saleMs, 50, "ms");
record("Stock start, nothing new", stock.startMs, 20, "ms");

const width = Math.max(...results.map((r) => r.measure.length));
console.log(`\nResource budget (${values.image ?? "node apps/server/dist/main.js"})\n`);
for (const r of results) {
  const value = r.value.toFixed(r.value < 10 ? 2 : 1);
  console.log(
    `  ${r.pass ? "ok  " : "FAIL"}  ${r.measure.padEnd(width)}  ${`${value} ${r.unit}`.padEnd(16)} ${r.target}`,
  );
}
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${failed === 0 ? "Every target met." : `${failed} target(s) missed.`}`);
if (values.json) writeFileSync(values.json, `${JSON.stringify(results, null, 2)}\n`);
process.exit(failed === 0 ? 0 : 1);
