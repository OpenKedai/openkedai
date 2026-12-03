import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createHubClient } from "@openkedai/api-client";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { eventually, newDevice, startHub } from "../hub/hub.testkit";
import { tempDir } from "../plugins/kernel.testkit";
import { createFileTenantSpace } from "../tenants";
import { ownerKey } from "./backup.testkit";
import { backupBeforeMigrating, FIRST_DELAY_MS, firstDelay, startBackups } from "./index";
import {
  findDatabases,
  listSnapshots,
  pruneSnapshots,
  snapshotName,
  takeSnapshot,
} from "./snapshot";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const quiet = { info: () => undefined, error: () => undefined };

/** A hub with one shop that has sold `orders` orders, still running. */
async function shopOnHub(orders: number) {
  const hub = await startHub();
  cleanup.push(() => hub.app.close());
  const counter = await newDevice({ shop: { tenantId: "shop-1", outletId: "outlet-1" } });
  cleanup.push(() => counter.close());
  const credentials = await createHubClient({ baseUrl: hub.url }).claim(
    await counter.claimRequest(),
  );
  const engine = counter.connect(hub.url, credentials);
  for (let n = 1; n <= orders; n++) await counter.sell(`order-${n}`);
  await eventually(async () => (await engine.pendingCount()) === 0);
  return { hub, counter, credentials };
}

/** Opens a gzipped snapshot file as a database, to look inside it. */
function openSnapshotFile(path: string) {
  const plain = `${path}.sqlite`;
  writeFileSync(plain, gunzipSync(readFileSync(path)));
  const db = new Database(plain, { readonly: true });
  cleanup.push(() => void db.close());
  return db;
}

describe("snapshots (M9)", () => {
  it("copies every database while the hub keeps running, ready to restore", async () => {
    const { hub } = await shopOnHub(3);
    const at = new Date("2026-10-28T07:40:00Z");
    const snapshot = await takeSnapshot(hub.dataDir, { at, serverVersion: "0.9.0" });

    expect(snapshot.name).toBe("2026-10-28T074000Z");
    expect(snapshot.files.map((file) => file.path)).toEqual([
      "hub.sqlite",
      "tenants/shop-1/shop.sqlite",
    ]);
    const manifest = JSON.parse(readFileSync(join(snapshot.dir, "manifest.json"), "utf8"));
    expect(manifest).toMatchObject({
      format: 1,
      createdAt: at.toISOString(),
      serverVersion: "0.9.0",
    });
    expect(manifest.files).toEqual(snapshot.files);

    const shop = openSnapshotFile(join(snapshot.dir, "tenants/shop-1/shop.sqlite.gz"));
    const closed = shop
      .prepare("SELECT count(*) AS n FROM events WHERE type = 'order.closed'")
      .get() as { n: number };
    expect(closed.n).toBe(3);
    const registry = openSnapshotFile(join(snapshot.dir, "hub.sqlite.gz"));
    expect(registry.prepare("SELECT id FROM tenants").all()).toEqual([{ id: "shop-1" }]);
  });

  it("gives each copy of a shop a new log id, so devices notice a restore", async () => {
    const { hub, credentials } = await shopOnHub(1);
    const client = createHubClient({ baseUrl: hub.url, token: credentials.deviceToken });
    const live = (await client.pullEvents(0, 1)).logId;
    expect(live).toMatch(/^[0-9a-f-]{36}$/);
    expect((await client.pullEvents(0, 1)).logId).toBe(live);

    const snapshot = await takeSnapshot(hub.dataDir, { at: new Date(), serverVersion: "test" });
    const shop = openSnapshotFile(join(snapshot.dir, "tenants/shop-1/shop.sqlite.gz"));
    const copied = shop
      .prepare("SELECT value FROM local_settings WHERE key = 'hub.log_id'")
      .get() as { value: string };
    expect(copied.value).toMatch(/^[0-9a-f-]{36}$/);
    expect(copied.value).not.toBe(live);
    // The running hub keeps its own.
    expect((await client.pullEvents(0, 1)).logId).toBe(live);
  });

  it("finds plugin databases too, and leaves earlier backups out", async () => {
    const dir = tempDir();
    mkdirSync(join(dir, "tenants/shop-1/plugins"), { recursive: true });
    mkdirSync(join(dir, "backups/2026-10-27T000000Z"), { recursive: true });
    for (const file of [
      "hub.sqlite",
      "tenants/shop-1/plugins/tally.sqlite",
      "backups/old.sqlite",
    ]) {
      new Database(join(dir, file)).close();
    }
    writeFileSync(join(dir, "tenants/shop-1/notes.txt"), "not a database");
    expect((await findDatabases(dir)).map((path) => path.slice(dir.length + 1))).toEqual([
      "hub.sqlite",
      "tenants/shop-1/plugins/tally.sqlite",
    ]);
  });

  it("keeps the newest snapshots and ignores unfinished ones", async () => {
    const dir = tempDir();
    for (const name of ["2026-10-01T000000Z", "2026-10-02T000000Z", "2026-10-03T000000Z"]) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "manifest.json"), "{}");
    }
    mkdirSync(join(dir, "2026-10-04T000000Z")); // interrupted: no manifest
    expect(await listSnapshots(dir)).toEqual([
      "2026-10-01T000000Z",
      "2026-10-02T000000Z",
      "2026-10-03T000000Z",
    ]);
    expect(await pruneSnapshots(dir, 2)).toEqual(["2026-10-01T000000Z"]);
    expect(readdirSync(dir).sort()).toEqual([
      "2026-10-02T000000Z",
      "2026-10-03T000000Z",
      "2026-10-04T000000Z",
    ]);
    expect(await pruneSnapshots(dir, 5)).toEqual([]);
  });

  it("names snapshots by their UTC time", () => {
    expect(snapshotName(new Date("2026-01-02T03:04:05.678Z"))).toBe("2026-01-02T030405Z");
  });
});

describe("the backup schedule", () => {
  const now = new Date("2026-10-28T12:00:00Z");

  it("takes the first snapshot a minute after start, or when the last one is due", () => {
    expect(firstDelay(undefined, 24, now)).toBe(FIRST_DELAY_MS);
    // The last one was 30 hours ago: overdue, so as soon as allowed.
    expect(firstDelay("2026-10-27T060000Z", 24, now)).toBe(FIRST_DELAY_MS);
    // Two hours ago, every 24 hours: in 22 hours.
    expect(firstDelay("2026-10-28T100000Z", 24, now)).toBe(22 * 3_600_000);
  });

  it("uploads each snapshot to S3 when it is on, encrypted, manifest last, and keeps the local copies", async () => {
    const { hub } = await shopOnHub(1);
    const owner = ownerKey();
    const keys: string[] = [];
    const server = createServer((req, res) => {
      keys.push(req.url ?? "");
      req.resume();
      req.on("end", () => res.end());
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => void server.close());
    const { port } = server.address() as AddressInfo;
    const backups = startBackups({
      dataDir: hub.dataDir,
      config: {
        intervalHours: 0,
        keep: 2,
        recipients: [owner.recipient],
        s3: {
          url: `http://127.0.0.1:${port}/bucket`,
          region: "us-east-1",
          accessKeyId: "key",
          secretAccessKey: "secret",
          prefix: "kedai/",
        },
      },
      serverVersion: "test",
      log: quiet,
      now: () => now,
    });
    cleanup.push(() => backups.stop());

    const snapshot = await backups.run();
    expect(snapshot?.name).toBe("2026-10-28T120000Z");
    expect(keys).toEqual([
      "/bucket/kedai/2026-10-28T120000Z/hub.sqlite.gz.age",
      "/bucket/kedai/2026-10-28T120000Z/tenants/shop-1/shop.sqlite.gz.age",
      "/bucket/kedai/2026-10-28T120000Z/manifest.json",
    ]);
    expect(await listSnapshots(join(hub.dataDir, "backups"))).toEqual(["2026-10-28T120000Z"]);
  });

  it("logs a failed upload instead of stopping the hub", async () => {
    const { hub } = await shopOnHub(1);
    const errors: object[] = [];
    const backups = startBackups({
      dataDir: hub.dataDir,
      config: {
        intervalHours: 0,
        keep: 7,
        recipients: [ownerKey().recipient],
        // Nothing listens here.
        s3: {
          url: "http://127.0.0.1:9/bucket",
          region: "us-east-1",
          accessKeyId: "k",
          secretAccessKey: "s",
          prefix: "",
        },
      },
      serverVersion: "test",
      log: { info: () => undefined, error: (details) => errors.push(details) },
    });
    cleanup.push(() => backups.stop());
    expect(await backups.run()).toBeUndefined();
    expect(errors).toHaveLength(1);
    // The local snapshot is still there.
    expect(await listSnapshots(join(hub.dataDir, "backups"))).toHaveLength(1);
  });

  it("never uploads a snapshot that isn't encrypted", async () => {
    const { hub } = await shopOnHub(1);
    let requests = 0;
    const server = createServer((req, res) => {
      requests++;
      req.resume();
      req.on("end", () => res.end());
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    cleanup.push(() => void server.close());
    const { port } = server.address() as AddressInfo;
    const errors: object[] = [];
    const backups = startBackups({
      dataDir: hub.dataDir,
      // The settings refuse this; the upload refuses it again.
      config: {
        intervalHours: 0,
        keep: 7,
        recipients: [],
        s3: {
          url: `http://127.0.0.1:${port}/bucket`,
          region: "us-east-1",
          accessKeyId: "k",
          secretAccessKey: "s",
          prefix: "",
        },
      },
      serverVersion: "test",
      log: { info: () => undefined, error: (details) => errors.push(details) },
    });
    cleanup.push(() => backups.stop());
    expect(await backups.run()).toBeUndefined();
    expect(String((errors[0] as { err: Error }).err.message)).toMatch(/isn't encrypted/);
    expect(requests).toBe(0);
  });
});

describe("before an update changes a shop's database", () => {
  it("keeps a copy of the file as it was", async () => {
    const dataDir = tempDir();
    const dir = join(dataDir, "tenants/shop-1");
    mkdirSync(dir, { recursive: true });
    // A shop file from an older OpenKedai, before any of today's migrations.
    const old = new Database(join(dir, "shop.sqlite"));
    old.exec(`CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);
      INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES ('ancient', 1);`);
    old.close();

    const at = new Date("2026-10-28T08:00:00Z");
    const tenants = createFileTenantSpace(dataDir, {
      beforeMigrating: backupBeforeMigrating(dataDir, { now: () => at }),
    });
    await tenants.create("shop-1");
    await tenants.close();

    const copy = join(
      dataDir,
      "backups/pre-migration/2026-10-28T080000Z/tenants/shop-1/shop.sqlite",
    );
    expect(existsSync(copy)).toBe(true);
    const saved = new Database(copy, { readonly: true });
    cleanup.push(() => void saved.close());
    expect(saved.prepare(`SELECT hash FROM "__drizzle_migrations"`).all()).toEqual([
      { hash: "ancient" },
    ]);

    // Opening it again changes nothing, so no second copy.
    const again = createFileTenantSpace(dataDir, {
      beforeMigrating: backupBeforeMigrating(dataDir, {
        now: () => new Date("2026-10-29T08:00:00Z"),
      }),
    });
    await again.create("shop-1");
    await again.close();
    expect(readdirSync(join(dataDir, "backups/pre-migration"))).toEqual(["2026-10-28T080000Z"]);
  });
});
