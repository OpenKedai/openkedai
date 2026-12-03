import { randomBytes } from "node:crypto";
import { newPairingCode, normalizePairingCode } from "@openkedai/sync";
import type Database from "better-sqlite3";
import { type DeviceAccess, hash, PAIRING_CODE_TTL_MS } from "./registry";

/**
 * Customer displays' tokens and pairing codes (ADR 0041), in their own tables of the hub's
 * registry: never in `device_tokens`, so `findDevice` and every route that uses it refuse a
 * display token, and a hub downgraded to before displays knows none. Only hashes are stored.
 */

export type DisplayIdentity = { tenantId: string; deviceId: string; registerId: string };

/** How often a display's last-seen time is written at most. */
const LAST_SEEN_EVERY_MS = 60_000;

/** Creates the two tables if they aren't there; the registry calls it when it opens. */
export function createDisplayTables(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS display_tokens (
      token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, device_id TEXT NOT NULL,
      register_id TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT, last_seen_at TEXT
    );
    CREATE TABLE IF NOT EXISTS display_pairing_codes (
      code_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, register_id TEXT NOT NULL,
      expires_at TEXT NOT NULL, used_at TEXT
    );
  `);
}

/** A one-time code a display pairs with to follow the till `registerId`, for 10 minutes. */
export function createDisplayPairingCode(
  sqlite: Database.Database,
  tenantId: string,
  registerId: string,
  now: Date,
): { code: string; expiresAt: string } {
  const code = newPairingCode((length) => randomBytes(length));
  const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MS).toISOString();
  sqlite
    .prepare("DELETE FROM display_pairing_codes WHERE expires_at < ? OR used_at IS NOT NULL")
    .run(now.toISOString());
  sqlite
    .prepare(
      "INSERT INTO display_pairing_codes (code_hash, tenant_id, register_id, expires_at) VALUES (?, ?, ?, ?)",
    )
    .run(hash(normalizePairingCode(code)), tenantId, registerId, expiresAt);
  return { code, expiresAt };
}

/** Uses up a display pairing code: its shop and till, or undefined if wrong, used or expired. */
export function useDisplayPairingCode(
  sqlite: Database.Database,
  code: string,
  now: Date,
): { tenantId: string; registerId: string } | undefined {
  const row = sqlite
    .prepare<[string, string, string], { tenant_id: string; register_id: string }>(
      `UPDATE display_pairing_codes SET used_at = ?
       WHERE code_hash = ? AND used_at IS NULL AND expires_at >= ?
       RETURNING tenant_id, register_id`,
    )
    .get(now.toISOString(), hash(normalizePairingCode(code)), now.toISOString());
  return row && { tenantId: row.tenant_id, registerId: row.register_id };
}

/** A new display token; only its hash is stored. */
export function issueDisplayToken(
  sqlite: Database.Database,
  display: DisplayIdentity,
  now: Date,
): string {
  const token = randomBytes(32).toString("base64url");
  sqlite
    .prepare(
      `INSERT INTO display_tokens (token_hash, tenant_id, device_id, register_id, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(hash(token), display.tenantId, display.deviceId, display.registerId, now.toISOString());
  return token;
}

/** The display a token belongs to, unless it was removed. Notes when it was last seen. */
export function findDisplay(
  sqlite: Database.Database,
  token: string,
  now: Date,
): DisplayIdentity | undefined {
  if (!token) return undefined;
  const tokenHash = hash(token);
  const row = sqlite
    .prepare<
      [string],
      { tenant_id: string; device_id: string; register_id: string; last_seen_at: string | null }
    >(
      `SELECT tenant_id, device_id, register_id, last_seen_at FROM display_tokens
       WHERE token_hash = ? AND revoked_at IS NULL`,
    )
    .get(tokenHash);
  if (!row) return undefined;
  const seen = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
  if (now.getTime() - seen >= LAST_SEEN_EVERY_MS) {
    sqlite
      .prepare("UPDATE display_tokens SET last_seen_at = ? WHERE token_hash = ?")
      .run(now.toISOString(), tokenHash);
  }
  return { tenantId: row.tenant_id, deviceId: row.device_id, registerId: row.register_id };
}

/** Whether a display token once worked and was taken back when its display was removed. */
export function displayWasRemoved(sqlite: Database.Database, token: string): boolean {
  if (!token) return false;
  return (
    sqlite
      .prepare<[string], { n: number }>(
        "SELECT 1 AS n FROM display_tokens WHERE token_hash = ? AND revoked_at IS NOT NULL",
      )
      .get(hash(token)) !== undefined
  );
}

/** Removes a display: its tokens stop working. A device id that isn't a display changes nothing. */
export function revokeDisplay(
  sqlite: Database.Database,
  tenantId: string,
  deviceId: string,
  now: Date,
): void {
  sqlite
    .prepare(
      `UPDATE display_tokens SET revoked_at = ?
       WHERE tenant_id = ? AND device_id = ? AND revoked_at IS NULL`,
    )
    .run(now.toISOString(), tenantId, deviceId);
}

/** Each display of a shop: removed when none of its tokens works, last seen, the till it follows. */
export function displayAccess(
  sqlite: Database.Database,
  tenantId: string,
): (DeviceAccess & { registerId: string })[] {
  return sqlite
    .prepare<
      [string],
      {
        device_id: string;
        register_id: string;
        active: number;
        revoked: string | null;
        seen: string | null;
      }
    >(
      `SELECT device_id, MAX(register_id) AS register_id, SUM(revoked_at IS NULL) AS active,
         MAX(revoked_at) AS revoked, MAX(last_seen_at) AS seen
       FROM display_tokens WHERE tenant_id = ? GROUP BY device_id`,
    )
    .all(tenantId)
    .map((row) => ({
      deviceId: row.device_id,
      registerId: row.register_id,
      removedAt: row.active > 0 ? null : row.revoked,
      lastSeenAt: row.seen,
    }));
}
