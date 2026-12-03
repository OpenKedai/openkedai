import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { newPairingCode, normalizePairingCode } from "@openkedai/sync";
import type Database from "better-sqlite3";
import { hash } from "../hub/registry";

/** How long a back office session lasts without being used. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
/** How long a sign-in code from a POS device works. */
export const SIGN_IN_CODE_TTL_MS = 30 * 60_000;
export const MIN_PASSWORD_LENGTH = 8;

/** scrypt cost: N = 2^15, r = 8 needs 32 MB for the moment a password is checked. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

export type Account = { id: string; email: string };
export type Membership = { tenantId: string; staffId: string };
export type Session = { accountId: string; email: string; tenantId: string; expiresAt: string };

/**
 * Back office accounts (ADR 0020), kept in the hub's registry next to device
 * tokens: an email and a password hash, linked to a staff member (an owner or
 * manager) in each shop the person runs. Sessions and one-time sign-in codes
 * keep only hashes, like device tokens.
 */
export class Accounts {
  private readonly sqlite: Database.Database;

  constructor(sqlite: Database.Database) {
    this.sqlite = sqlite;
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS account_shops (
        account_id TEXT NOT NULL, tenant_id TEXT NOT NULL, staff_id TEXT NOT NULL,
        PRIMARY KEY (account_id, tenant_id)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS account_shops_staff ON account_shops (tenant_id, staff_id);
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, tenant_id TEXT NOT NULL,
        created_at TEXT NOT NULL, expires_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sign_in_codes (
        code_hash TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, staff_id TEXT NOT NULL,
        expires_at TEXT NOT NULL, used_at TEXT
      );
    `);
  }

  findByEmail(email: string): Account | undefined {
    return this.sqlite
      .prepare<[string], Account>("SELECT id, email FROM accounts WHERE email = ?")
      .get(email.trim());
  }

  /** Checks an email and password. Takes as long whether or not the email exists. */
  async verify(email: string, password: string): Promise<Account | undefined> {
    const row = this.sqlite
      .prepare<[string], Account & { password_hash: string }>(
        "SELECT id, email, password_hash FROM accounts WHERE email = ?",
      )
      .get(email.trim());
    const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
    return row && ok ? { id: row.id, email: row.email } : undefined;
  }

  async create(email: string, password: string, now: Date): Promise<Account> {
    const id = randomUUID();
    const clean = email.trim();
    this.sqlite
      .prepare("INSERT INTO accounts (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
      .run(id, clean, await hashPassword(password), now.toISOString());
    return { id, email: clean };
  }

  /** Sets a new password and signs the account out everywhere. */
  async setPassword(accountId: string, password: string): Promise<void> {
    this.sqlite
      .prepare("UPDATE accounts SET password_hash = ? WHERE id = ?")
      .run(await hashPassword(password), accountId);
    this.sqlite.prepare("DELETE FROM sessions WHERE account_id = ?").run(accountId);
  }

  /** Gives an account a shop, as one of its staff. Replaces whoever had that staff member. */
  link(accountId: string, membership: Membership): void {
    this.sqlite
      .prepare("DELETE FROM account_shops WHERE tenant_id = ? AND (staff_id = ? OR account_id = ?)")
      .run(membership.tenantId, membership.staffId, accountId);
    this.sqlite
      .prepare("INSERT INTO account_shops (account_id, tenant_id, staff_id) VALUES (?, ?, ?)")
      .run(accountId, membership.tenantId, membership.staffId);
  }

  /** Takes back a staff member's back office access, and ends its sessions in that shop. */
  unlink(membership: Membership): void {
    const holder = this.forStaff(membership);
    if (!holder) return;
    this.sqlite
      .prepare("DELETE FROM account_shops WHERE tenant_id = ? AND staff_id = ?")
      .run(membership.tenantId, membership.staffId);
    this.sqlite
      .prepare("DELETE FROM sessions WHERE account_id = ? AND tenant_id = ?")
      .run(holder.id, membership.tenantId);
  }

  shopsOf(accountId: string): Membership[] {
    return this.sqlite
      .prepare<[string], { tenant_id: string; staff_id: string }>(
        "SELECT tenant_id, staff_id FROM account_shops WHERE account_id = ? ORDER BY tenant_id",
      )
      .all(accountId)
      .map((row) => ({ tenantId: row.tenant_id, staffId: row.staff_id }));
  }

  /** The account a staff member signs in with, if any. */
  forStaff(membership: Membership): Account | undefined {
    return this.sqlite
      .prepare<[string, string], Account>(
        `SELECT accounts.id, accounts.email FROM account_shops
         JOIN accounts ON accounts.id = account_shops.account_id
         WHERE account_shops.tenant_id = ? AND account_shops.staff_id = ?`,
      )
      .get(membership.tenantId, membership.staffId);
  }

  /** Every staff member with an account in a shop, by staff id. */
  emailsIn(tenantId: string): Map<string, string> {
    const rows = this.sqlite
      .prepare<[string], { staff_id: string; email: string }>(
        `SELECT account_shops.staff_id, accounts.email FROM account_shops
         JOIN accounts ON accounts.id = account_shops.account_id WHERE account_shops.tenant_id = ?`,
      )
      .all(tenantId);
    return new Map(rows.map((row) => [row.staff_id, row.email]));
  }

  startSession(accountId: string, tenantId: string, now: Date): string {
    const token = randomBytes(32).toString("base64url");
    this.sqlite
      .prepare(
        "INSERT INTO sessions (token_hash, account_id, tenant_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(hash(token), accountId, tenantId, now.toISOString(), expiry(now));
    return token;
  }

  /** The session behind a cookie, if it hasn't expired. Using it keeps it going. */
  findSession(token: string, now: Date): Session | undefined {
    const tokenHash = hash(token);
    const row = this.sqlite
      .prepare<
        [string, string],
        { account_id: string; email: string; tenant_id: string; expires_at: string }
      >(
        `SELECT sessions.account_id, accounts.email, sessions.tenant_id, sessions.expires_at
         FROM sessions JOIN accounts ON accounts.id = sessions.account_id
         WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
      )
      .get(tokenHash, now.toISOString());
    if (!row) return undefined;
    // Renew at most once an hour, so reads stay reads.
    let expiresAt = row.expires_at;
    if (Date.parse(expiresAt) - now.getTime() < SESSION_TTL_MS - 60 * 60_000) {
      expiresAt = expiry(now);
      this.sqlite
        .prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?")
        .run(expiresAt, tokenHash);
    }
    return { accountId: row.account_id, email: row.email, tenantId: row.tenant_id, expiresAt };
  }

  switchShop(token: string, tenantId: string): void {
    this.sqlite
      .prepare("UPDATE sessions SET tenant_id = ? WHERE token_hash = ?")
      .run(tenantId, hash(token));
  }

  endSession(token: string, now: Date): void {
    this.sqlite
      .prepare("DELETE FROM sessions WHERE token_hash = ? OR expires_at <= ?")
      .run(hash(token), now.toISOString());
  }

  /** A one-time code for a staff member to set up or reset their sign-in, valid 30 minutes. */
  createSignInCode(membership: Membership, now: Date): { code: string; expiresAt: string } {
    const code = newPairingCode((length) => randomBytes(length));
    const expiresAt = new Date(now.getTime() + SIGN_IN_CODE_TTL_MS).toISOString();
    this.sqlite
      .prepare("DELETE FROM sign_in_codes WHERE expires_at < ? OR used_at IS NOT NULL")
      .run(now.toISOString());
    this.sqlite
      .prepare(
        "INSERT INTO sign_in_codes (code_hash, tenant_id, staff_id, expires_at) VALUES (?, ?, ?, ?)",
      )
      .run(hash(normalizePairingCode(code)), membership.tenantId, membership.staffId, expiresAt);
    return { code, expiresAt };
  }

  /** Uses up a sign-in code; undefined when it is wrong, used or expired. */
  useSignInCode(code: string, now: Date): Membership | undefined {
    const row = this.sqlite
      .prepare<[string, string, string], { tenant_id: string; staff_id: string }>(
        `UPDATE sign_in_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL
         AND expires_at >= ? RETURNING tenant_id, staff_id`,
      )
      .get(now.toISOString(), hash(normalizePairingCode(code)), now.toISOString());
    return row && { tenantId: row.tenant_id, staffId: row.staff_id };
  }
}

function expiry(now: Date): string {
  return new Date(now.getTime() + SESSION_TTL_MS).toISOString();
}

function derive(password: string, salt: Buffer, params: typeof SCRYPT): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, params, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}

/** `scrypt$N$r$p$salt$key`, so the cost can be raised later without breaking old hashes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("base64"),
    key.toString("base64"),
  ].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, r, p, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) return false;
  const params = { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem };
  const expected = Buffer.from(key, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"), params);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Checked against when an email is unknown, so a wrong email takes as long as a wrong password. */
const DUMMY_HASH = `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${Buffer.alloc(16).toString("base64")}$${Buffer.alloc(KEY_LENGTH).toString("base64")}`;
