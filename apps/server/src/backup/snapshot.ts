import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, rm, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import Database from "better-sqlite3";
import { LOG_ID_KEY } from "../hub/shops";
import { encryptStream } from "./age";

/** Where snapshots go, inside the data folder. */
export const BACKUPS = "backups";

export type SnapshotFile = {
  /** Path of the database inside the data folder, with `/` separators. */
  path: string;
  /**
   * The snapshot's file, relative to the snapshot folder: `<path>.gz`, or `<path>.gz.age` when
   * encrypted to the owner's age key (ADR 0031).
   */
  file: string;
  /** Size and SHA-256 of that file, as written. */
  bytes: number;
  sha256: string;
};

export type Snapshot = {
  name: string;
  dir: string;
  files: SnapshotFile[];
};

export type SnapshotManifest = {
  format: 1;
  createdAt: string;
  serverVersion: string;
  /** The age public keys (`age1…`) the files are encrypted to; absent when they aren't. */
  recipients?: string[];
  files: SnapshotFile[];
};

/** `2026-10-28T074000Z`: sortable, and safe in file names and object keys. */
export function snapshotName(at: Date): string {
  const iso = at.toISOString();
  return `${iso.slice(0, 10)}T${iso.slice(11, 19).replaceAll(":", "")}Z`;
}

/** Every SQLite database in the data folder (the hub's, each shop's, plugins'), backups aside. */
export async function findDatabases(dataDir: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(dir: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (dir === dataDir && entry.name === BACKUPS) continue;
        await walk(path);
      } else if (entry.isFile() && entry.name.endsWith(".sqlite")) {
        found.push(path);
      }
    }
  }
  if (existsSync(dataDir)) await walk(dataDir);
  return found.sort();
}

/** A consistent copy of a live database, made with SQLite's online backup while it is in use. */
export async function copyDatabase(source: string, target: string): Promise<void> {
  await mkdir(dirname(target), { recursive: true });
  const db = new Database(source, { fileMustExist: true });
  try {
    await db.backup(target);
  } finally {
    db.close();
  }
}

/**
 * Gives a copy of a shop's database a new log id. A hub put back from the copy then answers with
 * an id its devices haven't seen, so they send their events again and read the log from the
 * start (ADR 0023). Databases without settings (the registry's, plugins') are left as they are.
 */
export function renewLogId(path: string): void {
  const db = new Database(path, { fileMustExist: true });
  try {
    const settings = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'local_settings'")
      .get();
    if (!settings) return;
    db.prepare(
      "INSERT INTO local_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    ).run(LOG_ID_KEY, randomUUID());
  } finally {
    db.close();
  }
}

/** The file name a database gets in a snapshot. */
export const snapshotFileName = (path: string, recipients: string[]): string =>
  recipients.length > 0 ? `${path}.gz.age` : `${path}.gz`;

/**
 * Gzips a file, then encrypts it to `recipients` when there are any, streaming: a database of
 * any size goes through in pieces of about 64 KiB.
 */
export async function packFile(
  source: string,
  target: string,
  recipients: string[],
): Promise<{ bytes: number; sha256: string }> {
  const hash = createHash("sha256");
  const tap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  const gzip = createGzip({ level: 6 });
  await mkdir(dirname(target), { recursive: true });
  if (recipients.length > 0) {
    await pipeline(
      createReadStream(source),
      gzip,
      encryptStream(recipients),
      tap,
      createWriteStream(target),
    );
  } else {
    await pipeline(createReadStream(source), gzip, tap, createWriteStream(target));
  }
  return { bytes: (await stat(target)).size, sha256: hash.digest("hex") };
}

export async function writeManifest(dir: string, manifest: SnapshotManifest): Promise<void> {
  await writeFile(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * Snapshots every database in the data folder into `<data>/backups/<name>/`, one gzip file each
 * (encrypted to `recipients` when given), plus a `manifest.json` written last (a snapshot without
 * one is incomplete). To restore, stop the server and run `restore` (./restore.ts).
 */
export async function takeSnapshot(
  dataDir: string,
  options: { at: Date; serverVersion: string; folder?: string; recipients?: string[] },
): Promise<Snapshot> {
  const recipients = options.recipients ?? [];
  const name = snapshotName(options.at);
  const dir = join(dataDir, BACKUPS, options.folder ?? "", name);
  await mkdir(dir, { recursive: true });
  const files: SnapshotFile[] = [];
  for (const source of await findDatabases(dataDir)) {
    const path = relative(dataDir, source).split(sep).join("/");
    const copy = join(dir, `${path}.tmp`);
    await copyDatabase(source, copy);
    renewLogId(copy);
    const file = snapshotFileName(path, recipients);
    const { bytes, sha256 } = await packFile(copy, join(dir, file), recipients);
    await unlink(copy);
    files.push({ path, file, bytes, sha256 });
  }
  await writeManifest(dir, {
    format: 1,
    createdAt: options.at.toISOString(),
    serverVersion: options.serverVersion,
    ...(recipients.length > 0 && { recipients }),
    files,
  });
  return { name, dir, files };
}

/** The finished snapshots in a folder, oldest first. */
export async function listSnapshots(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "manifest.json")))
    .map((entry) => entry.name)
    .sort();
}

/** Deletes all but the newest `keep` finished snapshots in a folder. */
export async function pruneSnapshots(dir: string, keep: number): Promise<string[]> {
  const names = await listSnapshots(dir);
  const old = names.slice(0, Math.max(0, names.length - keep));
  for (const name of old) await rm(join(dir, name), { recursive: true, force: true });
  return old;
}
