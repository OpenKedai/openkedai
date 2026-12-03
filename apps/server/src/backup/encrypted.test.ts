import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createHubClient } from "@openkedai/api-client";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { eventually, newDevice, startHub } from "../hub/hub.testkit";
import { tempDir } from "../plugins/kernel.testkit";
import { createFileTenantSpace } from "../tenants";
import type { Identity } from "./age";
import { ageDecrypt, ownerKey } from "./backup.testkit";
import { backupBeforeMigrating, restoreSnapshot } from "./index";
import { takeSnapshot } from "./snapshot";

// Backups encrypted to the owner's age key (ADR 0031).

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

const hasAge = spawnSync("age", ["--version"]).status === 0;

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
  return { hub };
}

/** Opens an encrypted snapshot file as a database, to look inside it. */
function openSnapshotFile(path: string, identity: Identity) {
  const plain = `${path}.sqlite`;
  writeFileSync(plain, gunzipSync(ageDecrypt(readFileSync(path), identity)));
  const db = new Database(plain, { readonly: true });
  cleanup.push(() => void db.close());
  return db;
}

describe("encrypted snapshots", () => {
  it("encrypts every file to the owner's age key when one is set (ADR 0031)", async () => {
    const { hub } = await shopOnHub(2);
    const owner = ownerKey();
    const second = ownerKey();
    const snapshot = await takeSnapshot(hub.dataDir, {
      at: new Date(),
      serverVersion: "test",
      recipients: [owner.recipient, second.recipient],
    });
    expect(snapshot.files.map((file) => file.file)).toEqual([
      "hub.sqlite.gz.age",
      "tenants/shop-1/shop.sqlite.gz.age",
    ]);
    const manifest = JSON.parse(readFileSync(join(snapshot.dir, "manifest.json"), "utf8"));
    expect(manifest.recipients).toEqual([owner.recipient, second.recipient]);
    // The manifest's size and hash are those of the encrypted file.
    for (const file of manifest.files as { file: string; bytes: number; sha256: string }[]) {
      const stored = readFileSync(join(snapshot.dir, file.file));
      expect(stored.subarray(0, 22).toString()).toBe("age-encryption.org/v1\n");
      expect(stored.length).toBe(file.bytes);
      expect(createHash("sha256").update(stored).digest("hex")).toBe(file.sha256);
    }
    // Nothing plain is left behind; either key opens it.
    expect(readdirSync(join(snapshot.dir, "tenants/shop-1"))).toEqual(["shop.sqlite.gz.age"]);
    for (const key of [owner, second]) {
      const shop = openSnapshotFile(
        join(snapshot.dir, "tenants/shop-1/shop.sqlite.gz.age"),
        key.identity,
      );
      const closed = shop
        .prepare("SELECT count(*) AS n FROM events WHERE type = 'order.closed'")
        .get() as { n: number };
      expect(closed.n).toBe(2);
    }
    expect(() =>
      openSnapshotFile(join(snapshot.dir, "hub.sqlite.gz.age"), ownerKey().identity),
    ).toThrow(/none of the keys/);
  });

  it.skipIf(!hasAge)("writes files the real age opens", async () => {
    const { hub } = await shopOnHub(1);
    const owner = ownerKey();
    const keyFile = join(tempDir(), "key.txt");
    writeFileSync(keyFile, owner.file, { mode: 0o600 });
    const snapshot = await takeSnapshot(hub.dataDir, {
      at: new Date(),
      serverVersion: "test",
      recipients: [owner.recipient],
    });
    const gz = execFileSync("age", ["-d", "-i", keyFile, join(snapshot.dir, "hub.sqlite.gz.age")]);
    const plain = join(tempDir(), "hub.sqlite");
    writeFileSync(plain, gunzipSync(gz));
    const registry = new Database(plain, { readonly: true });
    cleanup.push(() => void registry.close());
    expect(registry.prepare("SELECT id FROM tenants").all()).toEqual([{ id: "shop-1" }]);
  });
});

describe("encrypted copies before an update", () => {
  it("encrypts the copy when an age key is set, and restore puts it back (ADR 0031)", async () => {
    const dataDir = tempDir();
    const owner = ownerKey();
    for (const id of ["shop-1", "shop-2"]) {
      mkdirSync(join(dataDir, "tenants", id), { recursive: true });
      const old = new Database(join(dataDir, "tenants", id, "shop.sqlite"));
      old.exec(`CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);
        INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES ('ancient', 1);`);
      old.close();
    }
    const at = new Date("2026-10-28T08:00:00Z");
    const tenants = createFileTenantSpace(dataDir, {
      beforeMigrating: backupBeforeMigrating(dataDir, {
        now: () => at,
        recipients: [owner.recipient],
        serverVersion: "0.9.0",
      }),
    });
    // Both shops migrate in the same second: one folder, one manifest listing both.
    await Promise.all([tenants.create("shop-1"), tenants.create("shop-2")]);
    await tenants.close();

    const folder = join(dataDir, "backups/pre-migration/2026-10-28T080000Z");
    expect(readdirSync(join(folder, "tenants/shop-1"))).toEqual(["shop.sqlite.gz.age"]);
    const manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
    expect(manifest).toMatchObject({
      format: 1,
      serverVersion: "0.9.0",
      recipients: [owner.recipient],
    });
    expect(manifest.files.map((file: { path: string }) => file.path).sort()).toEqual([
      "tenants/shop-1/shop.sqlite",
      "tenants/shop-2/shop.sqlite",
    ]);

    // Going back: restore puts back the copies and moves the migrated files aside.
    const result = await restoreSnapshot({
      snapshotDir: folder,
      dataDir,
      identities: [owner.identity],
      now: new Date("2026-10-28T09:00:00Z"),
    });
    expect(result.restored.sort()).toEqual([
      "tenants/shop-1/shop.sqlite",
      "tenants/shop-2/shop.sqlite",
    ]);
    const restored = new Database(join(dataDir, "tenants/shop-1/shop.sqlite"), { readonly: true });
    cleanup.push(() => void restored.close());
    expect(restored.prepare(`SELECT hash FROM "__drizzle_migrations"`).all()).toEqual([
      { hash: "ancient" },
    ]);
    expect(
      existsSync(
        join(dataDir, "backups/before-restore/2026-10-28T090000Z/tenants/shop-1/shop.sqlite"),
      ),
    ).toBe(true);
  });
});
