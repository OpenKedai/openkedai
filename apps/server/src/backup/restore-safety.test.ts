import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { tempDir } from "../plugins/kernel.testkit";
import { ownerKey } from "./backup.testkit";
import { restoreSnapshot, type Snapshot, takeSnapshot } from "./index";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const step of cleanup.splice(0).reverse()) step();
});

/** A data folder with the hub's registry and one shop, each holding `label`. */
function dataFolder(label: string): string {
  const dir = tempDir();
  mkdirSync(join(dir, "tenants/shop-1/plugins"), { recursive: true });
  for (const path of ["hub.sqlite", "tenants/shop-1/shop.sqlite"]) {
    const db = new Database(join(dir, path));
    db.exec("CREATE TABLE label (value TEXT)");
    db.prepare("INSERT INTO label VALUES (?)").run(label);
    db.close();
  }
  writeFileSync(join(dir, "plugin-secrets.key"), "kept as it is");
  return dir;
}

function labelOf(path: string): string {
  const db = new Database(path, { readonly: true });
  cleanup.push(() => db.close());
  return (db.prepare("SELECT value FROM label").get() as { value: string }).value;
}

const manifestOf = (snapshot: Snapshot) =>
  JSON.parse(readFileSync(join(snapshot.dir, "manifest.json"), "utf8"));

describe("restoring a snapshot", () => {
  it("replaces every database for a full snapshot, moving the current ones aside", async () => {
    const dataDir = dataFolder("then");
    const owner = ownerKey();
    const snapshot = await takeSnapshot(dataDir, {
      at: new Date("2026-10-28T07:40:00Z"),
      serverVersion: "test",
      recipients: [owner.recipient],
    });
    // Since then: new labels, a shop added, and a WAL file next to the registry.
    for (const path of ["hub.sqlite", "tenants/shop-1/shop.sqlite"]) {
      const db = new Database(join(dataDir, path));
      db.prepare("UPDATE label SET value = 'now'").run();
      db.close();
    }
    mkdirSync(join(dataDir, "tenants/shop-2"));
    new Database(join(dataDir, "tenants/shop-2/shop.sqlite")).close();
    writeFileSync(join(dataDir, "hub.sqlite-wal"), "stale");

    const result = await restoreSnapshot({
      snapshotDir: snapshot.dir,
      dataDir,
      identities: [owner.identity],
      now: new Date("2026-10-29T09:00:00Z"),
    });
    expect(result.restored).toEqual(["hub.sqlite", "tenants/shop-1/shop.sqlite"]);
    expect(result.movedAside).toEqual([
      "hub.sqlite",
      "hub.sqlite-wal",
      "tenants/shop-1/shop.sqlite",
      "tenants/shop-2/shop.sqlite",
    ]);
    expect(result.asideDir).toBe(join(dataDir, "backups/before-restore/2026-10-29T090000Z"));
    expect(labelOf(join(dataDir, "hub.sqlite"))).toBe("then");
    expect(labelOf(join(dataDir, "tenants/shop-1/shop.sqlite"))).toBe("then");
    expect(existsSync(join(dataDir, "hub.sqlite-wal"))).toBe(false);
    expect(existsSync(join(dataDir, "tenants/shop-2/shop.sqlite"))).toBe(false);
    expect(labelOf(join(result.asideDir as string, "hub.sqlite"))).toBe("now");
    // Key files stay; the plugins folder stays.
    expect(readFileSync(join(dataDir, "plugin-secrets.key"), "utf8")).toBe("kept as it is");
    expect(existsSync(join(dataDir, "tenants/shop-1/plugins"))).toBe(true);
  });

  it("restores snapshots taken without a key, and snapshots from before encryption", async () => {
    const dataDir = dataFolder("then");
    const snapshot = await takeSnapshot(dataDir, { at: new Date(), serverVersion: "test" });
    expect(manifestOf(snapshot).recipients).toBeUndefined();
    const target = tempDir();
    await restoreSnapshot({ snapshotDir: snapshot.dir, dataDir: target });
    expect(labelOf(join(target, "tenants/shop-1/shop.sqlite"))).toBe("then");
  });

  it("changes nothing unless every file opens with the key given", async () => {
    const dataDir = dataFolder("now");
    const owner = ownerKey();
    const snapshot = await takeSnapshot(dataDir, {
      at: new Date(),
      serverVersion: "test",
      recipients: [owner.recipient],
    });
    const before = () => readdirSync(dataDir, { recursive: true }).sort();
    const listed = before();
    const attempt = (identities = [owner.identity]) =>
      restoreSnapshot({ snapshotDir: snapshot.dir, dataDir, identities });

    // No key: the message names the public key it was encrypted to.
    await expect(attempt([])).rejects.toThrow(
      new RegExp(`encrypted to ${owner.recipient}: give the private key`),
    );
    // Someone else's key.
    await expect(attempt([ownerKey().identity])).rejects.toThrow(
      /Can.t open hub\.sqlite\.gz\.age: none of the keys given can open this file/,
    );
    expect(before()).toEqual(listed);

    // A changed byte: the manifest's hash says so before anything is decrypted.
    const file = join(snapshot.dir, "tenants/shop-1/shop.sqlite.gz.age");
    const stored = readFileSync(file);
    const changed = Buffer.from(stored);
    changed[changed.length - 5] = (changed[changed.length - 5] as number) ^ 1;
    writeFileSync(file, changed);
    await expect(attempt()).rejects.toThrow(/damaged or incomplete/);
    // Even with the manifest changed to match, age's own check catches it.
    const manifest = manifestOf(snapshot);
    manifest.files[1].sha256 = createHash("sha256").update(changed).digest("hex");
    writeFileSync(join(snapshot.dir, "manifest.json"), JSON.stringify(manifest));
    await expect(attempt()).rejects.toThrow(/has been changed or damaged/);
    expect(before()).toEqual(listed);
    expect(labelOf(join(dataDir, "hub.sqlite"))).toBe("now");
  });

  it("refuses folders that aren't finished snapshots, and paths outside the data folder", async () => {
    const dataDir = dataFolder("now");
    const empty = tempDir();
    await expect(restoreSnapshot({ snapshotDir: empty, dataDir })).rejects.toThrow(
      /has no manifest\.json/,
    );
    const snapshot = await takeSnapshot(dataDir, { at: new Date(), serverVersion: "test" });
    const manifest = manifestOf(snapshot);
    for (const path of ["../outside.sqlite", "/etc/x.sqlite", "backups/x.sqlite", "notes.txt"]) {
      manifest.files[0] = { ...manifest.files[0], path, file: `${path}.gz` };
      writeFileSync(join(snapshot.dir, "manifest.json"), JSON.stringify(manifest));
      await expect(restoreSnapshot({ snapshotDir: snapshot.dir, dataDir }), path).rejects.toThrow(
        /lists a file it shouldn't/,
      );
    }
    writeFileSync(join(snapshot.dir, "manifest.json"), JSON.stringify({ format: 2, files: [] }));
    await expect(restoreSnapshot({ snapshotDir: snapshot.dir, dataDir })).rejects.toThrow(
      /not a snapshot manifest this version can read/,
    );
  });
});
