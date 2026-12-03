import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { chown, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { decryptStream, type Identity } from "./age";
import {
  BACKUPS,
  findDatabases,
  type SnapshotFile,
  type SnapshotManifest,
  snapshotName,
} from "./snapshot";

/** A restore that can't go ahead; the message is for the owner. The data is left as it was. */
export class RestoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestoreError";
  }
}

export type RestoreResult = {
  /** Databases put back, as paths in the data folder. */
  restored: string[];
  /** Databases (and their `-wal`/`-shm` files) moved out of the way, and where to. */
  movedAside: string[];
  asideDir: string | undefined;
};

/** SQLite's companions of a database file, moved with it so none is left beside another. */
const COMPANIONS = ["", "-wal", "-shm", "-journal"];

const SAFE_PATH =
  /^(?!backups\/)(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.sqlite$/;

async function readManifest(snapshotDir: string): Promise<SnapshotManifest> {
  const path = join(snapshotDir, "manifest.json");
  if (!existsSync(path)) {
    throw new RestoreError(
      `${snapshotDir} has no manifest.json: not a snapshot folder, or an unfinished snapshot`,
    );
  }
  const manifest = JSON.parse(await readFile(path, "utf8")) as SnapshotManifest;
  if (manifest.format !== 1 || !Array.isArray(manifest.files)) {
    throw new RestoreError(`${path} is not a snapshot manifest this version can read`);
  }
  if (manifest.files.length === 0) throw new RestoreError("This snapshot holds no databases");
  for (const file of manifest.files) {
    const ok =
      SAFE_PATH.test(file.path) &&
      !file.path.split("/").includes("..") &&
      (file.file === `${file.path}.gz` || file.file === `${file.path}.gz.age`);
    if (!ok) throw new RestoreError(`The manifest lists a file it shouldn't: ${file.file}`);
  }
  return manifest;
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

/** Decrypts (when it is an age file) and unzips a snapshot file, streaming. */
async function unpack(source: string, target: string, identities: Identity[]): Promise<void> {
  const out = createWriteStream(target);
  if (source.endsWith(".age")) {
    await pipeline(createReadStream(source), decryptStream(identities), createGunzip(), out);
  } else {
    await pipeline(createReadStream(source), createGunzip(), out);
  }
}

/** When run as root, gives a path (and its folders up to the data folder) the data folder's owner. */
async function sameOwner(dataDir: string, path: string): Promise<void> {
  if (process.getuid?.() !== 0) return;
  const { uid, gid } = await stat(dataDir);
  for (let at = path; at.startsWith(dataDir + sep); at = dirname(at)) await chown(at, uid, gid);
}

/**
 * Puts a snapshot back into a data folder, with the hub stopped (ADR 0023, ADR 0031):
 *
 * 1. Checks every file against the manifest's SHA-256, then decrypts and unzips each next to
 *    where it goes. Nothing in the data folder changes until all of them have opened.
 * 2. Moves the databases it replaces to `<data>/backups/before-restore/<time>/`: every database
 *    for a full snapshot (one with the hub's `hub.sqlite`), else those at the snapshot's paths
 *    (a `pre-migration` copy of one shop).
 * 3. Puts the snapshot's databases in their place.
 *
 * `identities` (the owner's age private keys) are used here only, never written anywhere. Each
 * snapshot already carries a new log id, so devices notice the restore and send their sales
 * again. Key files in the data folder (`plugin-secrets.key`…) are left as they are.
 */
export async function restoreSnapshot(options: {
  snapshotDir: string;
  dataDir: string;
  identities?: Identity[];
  now?: Date;
}): Promise<RestoreResult> {
  const { snapshotDir } = options;
  const dataDir = resolve(options.dataDir);
  const identities = options.identities ?? [];
  const manifest = await readManifest(snapshotDir);
  const files: SnapshotFile[] = manifest.files;
  if (identities.length === 0 && files.some((file) => file.file.endsWith(".age"))) {
    const to = manifest.recipients?.length ? ` to ${manifest.recipients.join(", ")}` : "";
    throw new RestoreError(
      `This snapshot is encrypted${to}: give the private key that goes with it (--identity <key file>)`,
    );
  }

  for (const file of files) {
    const source = join(snapshotDir, file.file);
    if (!existsSync(source)) throw new RestoreError(`${file.file} is missing from the snapshot`);
    if ((await sha256Of(source)) !== file.sha256) {
      throw new RestoreError(
        `${file.file} is damaged or incomplete: it doesn't match the manifest`,
      );
    }
  }

  const staged: string[] = [];
  try {
    for (const file of files) {
      const target = `${join(dataDir, file.path)}.restoring`;
      await mkdir(dirname(target), { recursive: true });
      staged.push(target);
      try {
        await unpack(join(snapshotDir, file.file), target, identities);
      } catch (error) {
        throw new RestoreError(`Can't open ${file.file}: ${(error as Error).message}`);
      }
    }
  } catch (error) {
    for (const target of staged) await rm(target, { force: true });
    throw error;
  }

  const full = files.some((file) => file.path === "hub.sqlite");
  const replaced = new Set(files.map((file) => file.path));
  if (full) {
    for (const path of await findDatabases(dataDir)) {
      replaced.add(relative(dataDir, path).split(sep).join("/"));
    }
  }
  const asideDir = join(
    dataDir,
    BACKUPS,
    "before-restore",
    snapshotName(options.now ?? new Date()),
  );
  const movedAside: string[] = [];
  for (const path of [...replaced].sort()) {
    for (const companion of COMPANIONS) {
      const from = join(dataDir, path + companion);
      if (!existsSync(from)) continue;
      const to = join(asideDir, path + companion);
      await mkdir(dirname(to), { recursive: true });
      await rename(from, to);
      await sameOwner(dataDir, to);
      movedAside.push(path + companion);
    }
  }

  for (const file of files) {
    const target = join(dataDir, file.path);
    await rename(`${target}.restoring`, target);
    await sameOwner(dataDir, target);
  }
  return {
    restored: files.map((file) => file.path),
    movedAside,
    asideDir: movedAside.length > 0 ? asideDir : undefined,
  };
}
