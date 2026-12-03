import { existsSync } from "node:fs";
import { mkdir, readFile, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import type Database from "better-sqlite3";
import type { BackupConfig } from "../config";
import { putFile } from "./s3";
import {
  BACKUPS,
  listSnapshots,
  packFile,
  pruneSnapshots,
  renewLogId,
  type Snapshot,
  type SnapshotManifest,
  snapshotFileName,
  snapshotName,
  takeSnapshot,
  writeManifest,
} from "./snapshot";

export { restoreSnapshot } from "./restore";
export { BACKUPS, listSnapshots, type Snapshot, takeSnapshot } from "./snapshot";

type Log = {
  info: (details: object, message: string) => void;
  error: (details: object, message: string) => void;
};

/** How long after start the first snapshot waits when one is due, so starting stays quick. */
export const FIRST_DELAY_MS = 60_000;

/** `2026-10-28T074000Z` back to a date. */
function takenAt(name: string): number {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(name);
  return match ? Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}Z`) : 0;
}

/** Milliseconds until the first snapshot after a start, given the newest one there is. */
export function firstDelay(last: string | undefined, intervalHours: number, now: Date): number {
  const due = last ? takenAt(last) + intervalHours * 3_600_000 : 0;
  return Math.max(FIRST_DELAY_MS, due - now.getTime());
}

export type Backups = {
  /** Takes a snapshot now (and uploads it when S3 is on). Never throws; logs failures. */
  run: () => Promise<Snapshot | undefined>;
  stop: () => void;
};

/**
 * Scheduled snapshots of every database (ADR 0023): the first one a minute after start when one
 * is due, then every `intervalHours`. Timers are the server's only idle work and never keep the
 * process alive.
 */
export function startBackups(options: {
  dataDir: string;
  config: BackupConfig;
  serverVersion: string;
  log: Log;
  now?: () => Date;
}): Backups {
  const { dataDir, config, log } = options;
  const now = options.now ?? (() => new Date());
  const folder = join(dataDir, BACKUPS);
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<Snapshot | undefined> | undefined;
  let stopped = false;

  async function upload(snapshot: Snapshot): Promise<void> {
    const s3 = config.s3;
    if (!s3) return;
    // Nothing leaves the hub unencrypted (ADR 0031); the settings already insist on a key.
    if (snapshot.files.some((file) => !file.file.endsWith(".age"))) {
      throw new Error("not uploading a snapshot that isn't encrypted");
    }
    for (const file of snapshot.files) {
      await putFile(
        s3,
        `${snapshot.name}/${file.file}`,
        join(snapshot.dir, file.file),
        "application/octet-stream",
      );
    }
    // Last, so a snapshot in the bucket with a manifest is complete.
    await putFile(
      s3,
      `${snapshot.name}/manifest.json`,
      join(snapshot.dir, "manifest.json"),
      "application/json",
    );
  }

  async function snapshotOnce(): Promise<Snapshot | undefined> {
    const started = Date.now();
    try {
      const snapshot = await takeSnapshot(dataDir, {
        at: now(),
        serverVersion: options.serverVersion,
        recipients: config.recipients,
      });
      const removed = await pruneSnapshots(folder, config.keep);
      const bytes = snapshot.files.reduce((sum, file) => sum + file.bytes, 0);
      log.info(
        {
          snapshot: snapshot.name,
          files: snapshot.files.length,
          bytes,
          encrypted: config.recipients.length > 0,
          removed: removed.length,
        },
        "backup snapshot taken",
      );
      if (config.s3) {
        await upload(snapshot);
        log.info({ snapshot: snapshot.name, ms: Date.now() - started }, "backup uploaded to S3");
      }
      return snapshot;
    } catch (error) {
      log.error({ err: error }, "backup failed");
      return undefined;
    }
  }

  function run(): Promise<Snapshot | undefined> {
    running ??= snapshotOnce().finally(() => {
      running = undefined;
    });
    return running;
  }

  function schedule(delay: number): void {
    if (stopped) return;
    timer = setTimeout(() => {
      void run().then(() => schedule(config.intervalHours * 3_600_000));
    }, delay);
    timer.unref();
  }

  if (config.intervalHours > 0) {
    void listSnapshots(folder).then((names) => {
      schedule(firstDelay(names.at(-1), config.intervalHours, now()));
    });
  }

  return {
    run,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

/**
 * A copy of a shop's database before migrations change it, in
 * `<data>/backups/pre-migration/<time>/tenants/<id>/`. Without an age key it is plain SQLite,
 * `shop.sqlite`, ready to put back. With one it is `shop.sqlite.gz.age` with a manifest, like a
 * snapshot, and `restore` puts it back (ADR 0031).
 */
export function backupBeforeMigrating(
  dataDir: string,
  options: { now?: () => Date; recipients?: string[]; serverVersion?: string } = {},
) {
  const now = options.now ?? (() => new Date());
  const recipients = options.recipients ?? [];
  // One at a time, so shops copied in the same second share one manifest.
  let queue: Promise<void> = Promise.resolve();

  async function copy(tenantId: string, sqlite: Database.Database): Promise<void> {
    const at = now();
    const folder = join(dataDir, BACKUPS, "pre-migration", snapshotName(at));
    const path = `tenants/${tenantId}/shop.sqlite`;
    const plain = join(folder, path);
    await mkdir(dirname(plain), { recursive: true });
    if (recipients.length === 0) {
      await sqlite.backup(plain);
      renewLogId(plain);
      return;
    }
    // The plain copy exists only while it is compressed and encrypted.
    const temp = `${plain}.tmp`;
    try {
      await sqlite.backup(temp);
      renewLogId(temp);
      const file = snapshotFileName(path, recipients);
      const { bytes, sha256 } = await packFile(temp, join(folder, file), recipients);
      const manifestPath = join(folder, "manifest.json");
      const manifest: SnapshotManifest = existsSync(manifestPath)
        ? JSON.parse(await readFile(manifestPath, "utf8"))
        : {
            format: 1,
            createdAt: at.toISOString(),
            serverVersion: options.serverVersion ?? "",
            recipients,
            files: [],
          };
      manifest.files = [
        ...manifest.files.filter((f) => f.path !== path),
        { path, file, bytes, sha256 },
      ];
      await writeManifest(folder, manifest);
    } finally {
      await unlink(temp).catch(() => undefined);
    }
  }

  return (tenantId: string, sqlite: Database.Database): Promise<void> => {
    const run = queue.then(() => copy(tenantId, sqlite));
    queue = run.catch(() => undefined);
    return run;
  };
}
