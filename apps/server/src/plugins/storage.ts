import type { PluginStorage, SqlParams } from "@openkedai/plugin-sdk";
import Database from "better-sqlite3";

/** A plugin's own SQLite file for one tenant, plus the kernel's bookkeeping in it. */
export type PluginDatabase = {
  storage: PluginStorage;
  /** How far the plugin's event handlers got in the tenant's log. */
  cursor(): number;
  setCursor(cursor: number): void;
  savedSettings(): Record<string, unknown>;
  saveSettings(values: Record<string, unknown>): void;
  close(): void;
};

/**
 * Opens (or creates) the file. Tables starting with `_openkedai_` belong to the
 * kernel; everything else is the plugin's.
 */
export function openPluginDatabase(path: string): PluginDatabase {
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _openkedai_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS _openkedai_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  const readState = sqlite.prepare<[string], { value: string }>(
    "SELECT value FROM _openkedai_state WHERE key = ?",
  );
  const writeState = sqlite.prepare<[string, string]>(
    "INSERT INTO _openkedai_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  const state = <T>(key: string, fallback: T): T => {
    const row = readState.get(key);
    return row ? (JSON.parse(row.value) as T) : fallback;
  };

  const readKv = sqlite.prepare<[string], { value: string }>(
    "SELECT value FROM _openkedai_kv WHERE key = ?",
  );
  const writeKv = sqlite.prepare<[string, string]>(
    "INSERT INTO _openkedai_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  const deleteKv = sqlite.prepare<[string]>("DELETE FROM _openkedai_kv WHERE key = ?");

  const params = (values: SqlParams | undefined) =>
    values === undefined ? [] : Array.isArray(values) ? values : [values];

  const storage: PluginStorage = {
    exec: (sql) => {
      sqlite.exec(sql);
    },
    run: (sql, values) => ({ changes: sqlite.prepare(sql).run(...params(values)).changes }),
    all: <Row>(sql: string, values?: SqlParams) =>
      sqlite.prepare(sql).all(...params(values)) as Row[],
    get: <Row>(sql: string, values?: SqlParams) =>
      sqlite.prepare(sql).get(...params(values)) as Row | undefined,
    transaction: (fn) => sqlite.transaction(fn)(),
    kv: {
      get: <T>(key: string) => {
        const row = readKv.get(key);
        return row ? (JSON.parse(row.value) as T) : undefined;
      },
      set: (key, value) => {
        if (value === undefined) deleteKv.run(key);
        else writeKv.run(key, JSON.stringify(value));
      },
      delete: (key) => {
        deleteKv.run(key);
      },
    },
  };

  return {
    storage,
    cursor: () => state("cursor", 0),
    setCursor: (cursor) => {
      writeState.run("cursor", JSON.stringify(cursor));
    },
    savedSettings: () => state("settings", {}),
    saveSettings: (values) => {
      writeState.run("settings", JSON.stringify(values));
    },
    close: () => sqlite.close(),
  };
}
