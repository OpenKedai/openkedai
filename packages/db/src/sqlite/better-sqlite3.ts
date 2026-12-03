import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { createDrizzleEventStore } from "../event-store/drizzle";
import type { EventStore } from "../event-store/types";
import { runMigrations } from "../migrate";

export type OpenDatabase = {
  db: BetterSQLite3Database;
  events: EventStore;
  close: () => void;
};

export type OpenOptions = {
  /** Runs before migrations change an existing database, e.g. to back it up with `sqlite.backup()`. */
  beforeMigrating?: (sqlite: Database.Database) => Promise<void>;
};

/**
 * Opens (or creates) a SQLite database file, e.g. one tenant's file on the
 * server, and brings its schema up to date. `":memory:"` gives a throwaway database.
 */
export async function openDatabase(path: string, options: OpenOptions = {}): Promise<OpenDatabase> {
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite);

  try {
    const before = options.beforeMigrating;
    const exec = (script: string) => {
      sqlite.exec(script);
    };
    await runMigrations(db, exec, before && (() => before(sqlite)));
  } catch (error) {
    sqlite.close();
    throw error;
  }
  return { db, events: createDrizzleEventStore(db), close: () => sqlite.close() };
}
