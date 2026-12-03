import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { newPairingCode, normalizePairingCode } from "@openkedai/sync";
import Database from "better-sqlite3";
import { createDisplayTables } from "./display-tokens";

/** How long a pairing code works. */
export const PAIRING_CODE_TTL_MS = 10 * 60_000;

export type DeviceIdentity = { tenantId: string; deviceId: string };

/** A device's access as the registry sees it: when it was removed and last seen. */
export type DeviceAccess = {
  deviceId: string;
  removedAt: string | null;
  lastSeenAt: string | null;
};

/** How often a device's last-seen time is written at most. */
const LAST_SEEN_EVERY_MS = 60_000;

/**
 * The hub's own small database, `<data>/hub.sqlite` (ADR 0019): which shops it
 * serves, the hash of every device token, pairing codes and the setup code.
 * Shops' data lives in their own files.
 */
export class HubRegistry {
  /** Shared with the back office's accounts (ADR 0020). */
  readonly sqlite: Database.Database;

  constructor(path: string) {
    this.sqlite = new Database(path);
    this.sqlite.pragma("journal_mode = WAL");
    this.sqlite.pragma("synchronous = NORMAL");
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS hub_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tenants (
        id TEXT PRIMARY KEY, outlet_id TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_tokens (
        token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, device_id TEXT NOT NULL,
        created_at TEXT NOT NULL, revoked_at TEXT
      );
      CREATE TABLE IF NOT EXISTS pairing_codes (
        code_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT
      );
    `);
    const columns = this.sqlite
      .prepare<[], { name: string }>("PRAGMA table_info(device_tokens)")
      .all()
      .map((column) => column.name);
    if (!columns.includes("last_seen_at")) {
      this.sqlite.exec("ALTER TABLE device_tokens ADD COLUMN last_seen_at TEXT");
    }
    // Customer displays' tokens and codes (ADR 0041), kept apart from device tokens.
    createDisplayTables(this.sqlite);
  }

  close(): void {
    this.sqlite.close();
  }

  tenantIds(): string[] {
    return this.sqlite
      .prepare<[], { id: string }>("SELECT id FROM tenants ORDER BY created_at")
      .all()
      .map((row) => row.id);
  }

  isClaimed(): boolean {
    return this.tenantIds().length > 0;
  }

  /**
   * The setup code a first device claims the hub with: `preset` when given
   * (`OPENKEDAI_SETUP_CODE`), otherwise one made once and kept.
   */
  setupCode(preset?: string): string {
    if (preset) return preset;
    const stored = this.state("setup_code");
    if (stored) return stored;
    const code = newPairingCode((length) => randomBytes(length));
    this.setState("setup_code", code);
    return code;
  }

  /**
   * This hub's id, made once and kept: in its mDNS record and its info, so a
   * device that finds hubs on the network follows only its own (M8.5).
   */
  hubId(): string {
    const stored = this.state("hub_id");
    if (stored) return stored;
    const id = randomBytes(12).toString("base64url");
    this.setState("hub_id", id);
    return id;
  }

  checkSetupCode(given: string, preset?: string): boolean {
    return safeEqual(normalizePairingCode(given), normalizePairingCode(this.setupCode(preset)));
  }

  addTenant(tenantId: string, outletId: string, now: Date): void {
    this.sqlite
      .prepare("INSERT INTO tenants (id, outlet_id, created_at) VALUES (?, ?, ?)")
      .run(tenantId, outletId, now.toISOString());
  }

  /** A new device token; only its hash is stored. */
  issueToken(identity: DeviceIdentity, now: Date): string {
    const token = randomBytes(32).toString("base64url");
    this.sqlite
      .prepare(
        "INSERT INTO device_tokens (token_hash, tenant_id, device_id, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(hash(token), identity.tenantId, identity.deviceId, now.toISOString());
    return token;
  }

  /** The device a token belongs to, unless it was removed. Notes when it was last seen. */
  findDevice(token: string, now = new Date()): DeviceIdentity | undefined {
    const tokenHash = hash(token);
    const row = this.sqlite
      .prepare<[string], { tenant_id: string; device_id: string; last_seen_at: string | null }>(
        "SELECT tenant_id, device_id, last_seen_at FROM device_tokens WHERE token_hash = ? AND revoked_at IS NULL",
      )
      .get(tokenHash);
    if (!row) return undefined;
    const seen = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
    if (now.getTime() - seen >= LAST_SEEN_EVERY_MS) {
      this.sqlite
        .prepare("UPDATE device_tokens SET last_seen_at = ? WHERE token_hash = ?")
        .run(now.toISOString(), tokenHash);
    }
    return { tenantId: row.tenant_id, deviceId: row.device_id };
  }

  /** The hashes of a device's working tokens, for proving this hub is its own (M8.5). */
  activeTokenHashes(deviceId: string): string[] {
    return this.sqlite
      .prepare<[string], { token_hash: string }>(
        "SELECT token_hash FROM device_tokens WHERE device_id = ? AND revoked_at IS NULL",
      )
      .all(deviceId)
      .map((row) => row.token_hash);
  }

  /** Whether a token once worked and was taken back when its device was removed. */
  wasRemoved(token: string): boolean {
    return (
      this.sqlite
        .prepare<[string], { n: number }>(
          "SELECT 1 AS n FROM device_tokens WHERE token_hash = ? AND revoked_at IS NOT NULL",
        )
        .get(hash(token)) !== undefined
    );
  }

  /**
   * Each device of a shop that ever had a token: removed when none of its
   * tokens works any more, and when it was last seen.
   */
  deviceAccess(tenantId: string): DeviceAccess[] {
    return this.sqlite
      .prepare<
        [string],
        { device_id: string; active: number; revoked: string | null; seen: string | null }
      >(
        `SELECT device_id, SUM(revoked_at IS NULL) AS active, MAX(revoked_at) AS revoked,
           MAX(last_seen_at) AS seen
         FROM device_tokens WHERE tenant_id = ? GROUP BY device_id`,
      )
      .all(tenantId)
      .map((row) => ({
        deviceId: row.device_id,
        removedAt: row.active > 0 ? null : row.revoked,
        lastSeenAt: row.seen,
      }));
  }

  /** Removes a device: every token it holds stops working. */
  revokeDevice(identity: DeviceIdentity, now: Date): void {
    this.sqlite
      .prepare(
        "UPDATE device_tokens SET revoked_at = ? WHERE tenant_id = ? AND device_id = ? AND revoked_at IS NULL",
      )
      .run(now.toISOString(), identity.tenantId, identity.deviceId);
  }

  /** A new one-time pairing code for a shop, valid for 10 minutes. */
  createPairingCode(tenantId: string, now: Date): { code: string; expiresAt: string } {
    const code = newPairingCode((length) => randomBytes(length));
    const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MS).toISOString();
    this.sqlite
      .prepare("DELETE FROM pairing_codes WHERE expires_at < ? OR used_at IS NOT NULL")
      .run(now.toISOString());
    this.sqlite
      .prepare("INSERT INTO pairing_codes (code_hash, tenant_id, expires_at) VALUES (?, ?, ?)")
      .run(hash(normalizePairingCode(code)), tenantId, expiresAt);
    return { code, expiresAt };
  }

  /** Uses up a pairing code. Returns its shop, or undefined if it is wrong, used or expired. */
  usePairingCode(code: string, now: Date): string | undefined {
    const codeHash = hash(normalizePairingCode(code));
    const used = this.sqlite
      .prepare<[string, string, string], { tenant_id: string }>(
        "UPDATE pairing_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at >= ? RETURNING tenant_id",
      )
      .get(now.toISOString(), codeHash, now.toISOString());
    return used?.tenant_id;
  }

  private state(key: string): string | undefined {
    return this.sqlite
      .prepare<[string], { value: string }>("SELECT value FROM hub_state WHERE key = ?")
      .get(key)?.value;
  }

  private setState(key: string, value: string): void {
    this.sqlite
      .prepare(
        "INSERT INTO hub_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }
}

export function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(hash(a));
  const right = Buffer.from(hash(b));
  return timingSafeEqual(left, right);
}
