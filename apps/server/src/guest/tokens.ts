import { createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type Database from "better-sqlite3";

/** A table's permanent code, or one party's code printed on a slip (ADR 0028). */
export type GuestTokenKind = "table" | "sitting";

export type GuestAccess = { tenantId: string; kind: GuestTokenKind; subjectId: string };

/** 128 random bits, base64url: 22 characters. */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

/**
 * Guests' codes (ADR 0028), kept in the hub's registry next to device tokens, so a code finds its
 * shop on a hub with several. Only each code's SHA-256 hash is stored.
 *
 * - A table's code is derived from a key in the data folder (`guest-codes.key`, outside the
 *   databases and their backups), the shop, the table and a generation, so the back office can
 *   show the same QR again. Replacing it moves to the next generation.
 * - A sitting's code is random, shown once to print, and ends with the party.
 *
 * A wrong, replaced or forged code finds nothing, the same as an unknown one.
 */
export class GuestTokens {
  private readonly sqlite: Database.Database;
  private readonly key: Buffer;

  constructor(sqlite: Database.Database, keyPath: string) {
    this.sqlite = sqlite;
    this.key = loadKey(keyPath);
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS guest_tokens (
        token_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, kind TEXT NOT NULL,
        subject_id TEXT NOT NULL, generation INTEGER NOT NULL, created_at TEXT NOT NULL,
        replaced_at TEXT
      );
      CREATE INDEX IF NOT EXISTS guest_tokens_subject_idx
        ON guest_tokens (tenant_id, kind, subject_id);
    `);
  }

  /** Who a code lets in, unless it is malformed, unknown or replaced. */
  find(token: string): GuestAccess | undefined {
    if (!TOKEN.test(token)) return undefined;
    const row = this.sqlite
      .prepare<[string], { tenant_id: string; kind: GuestTokenKind; subject_id: string }>(
        "SELECT tenant_id, kind, subject_id FROM guest_tokens WHERE token_hash = ? AND replaced_at IS NULL",
      )
      .get(hash(token));
    return row && { tenantId: row.tenant_id, kind: row.kind, subjectId: row.subject_id };
  }

  /** A table's permanent code: the current one, or a new one if it has none (or was replaced). */
  tableToken(tenantId: string, tableId: string, now: Date): string {
    const active = this.active(tenantId, "table", tableId);
    if (active) {
      const token = this.derive(tenantId, tableId, active.generation);
      if (hash(token) === active.token_hash) return token;
      // The key file was replaced (a restore without it): this code can't be shown again.
      this.replace(tenantId, "table", tableId, now);
    }
    const generation = this.lastGeneration(tenantId, "table", tableId) + 1;
    const token = this.derive(tenantId, tableId, generation);
    this.insert(tenantId, "table", tableId, generation, token, now);
    return token;
  }

  /** Stops a table's code working; the next one asked for is new. */
  replaceTable(tenantId: string, tableId: string, now: Date): void {
    this.replace(tenantId, "table", tableId, now);
  }

  /** Stops every table code of a shop working. */
  replaceAllTables(tenantId: string, now: Date): void {
    this.sqlite
      .prepare(
        "UPDATE guest_tokens SET replaced_at = ? WHERE tenant_id = ? AND kind = 'table' AND replaced_at IS NULL",
      )
      .run(now.toISOString(), tenantId);
  }

  /** A new random code for a party, to print; the party's earlier codes stop working. */
  issueSitting(tenantId: string, partyId: string, now: Date): string {
    this.replace(tenantId, "sitting", partyId, now);
    const token = randomBytes(16).toString("base64url");
    const generation = this.lastGeneration(tenantId, "sitting", partyId) + 1;
    this.insert(tenantId, "sitting", partyId, generation, token, now);
    return token;
  }

  /** Ends a party's codes, when it leaves. */
  endSitting(tenantId: string, partyId: string, now: Date): void {
    this.replace(tenantId, "sitting", partyId, now);
  }

  private derive(tenantId: string, tableId: string, generation: number): string {
    return createHmac("sha256", this.key)
      .update(`table\n${tenantId}\n${tableId}\n${generation}`)
      .digest()
      .subarray(0, 16)
      .toString("base64url");
  }

  private active(tenantId: string, kind: GuestTokenKind, subjectId: string) {
    return this.sqlite
      .prepare<[string, string, string], { token_hash: string; generation: number }>(
        `SELECT token_hash, generation FROM guest_tokens
         WHERE tenant_id = ? AND kind = ? AND subject_id = ? AND replaced_at IS NULL
         ORDER BY generation DESC LIMIT 1`,
      )
      .get(tenantId, kind, subjectId);
  }

  private lastGeneration(tenantId: string, kind: GuestTokenKind, subjectId: string): number {
    const row = this.sqlite
      .prepare<[string, string, string], { last: number | null }>(
        "SELECT MAX(generation) AS last FROM guest_tokens WHERE tenant_id = ? AND kind = ? AND subject_id = ?",
      )
      .get(tenantId, kind, subjectId);
    return row?.last ?? 0;
  }

  private insert(
    tenantId: string,
    kind: GuestTokenKind,
    subjectId: string,
    generation: number,
    token: string,
    now: Date,
  ): void {
    this.sqlite
      .prepare(
        `INSERT INTO guest_tokens (token_hash, tenant_id, kind, subject_id, generation, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(hash(token), tenantId, kind, subjectId, generation, now.toISOString());
  }

  private replace(tenantId: string, kind: GuestTokenKind, subjectId: string, now: Date): void {
    this.sqlite
      .prepare(
        `UPDATE guest_tokens SET replaced_at = ?
         WHERE tenant_id = ? AND kind = ? AND subject_id = ? AND replaced_at IS NULL`,
      )
      .run(now.toISOString(), tenantId, kind, subjectId);
  }
}

function hash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The key table codes are derived from: made once, readable only by the server's user. */
function loadKey(path: string): Buffer {
  if (existsSync(path)) {
    const key = Buffer.from(readFileSync(path, "utf8").trim(), "hex");
    if (key.length >= 32) return key;
  }
  const key = randomBytes(32);
  writeFileSync(path, `${key.toString("hex")}\n`, { mode: 0o600 });
  return key;
}
