// The driver module alone: the package root also loads live-query helpers that import expo-sqlite.
import { drizzle, type ExpoSQLiteDatabase } from "drizzle-orm/expo-sqlite/driver";
import type { SQLiteDatabase } from "expo-sqlite";
import { createDrizzleEventStore } from "../event-store/drizzle";
import type { EventStore } from "../event-store/types";
import { runMigrations } from "../migrate";

export type DeviceDatabase = {
  db: ExpoSQLiteDatabase;
  events: EventStore;
};

/**
 * Sets up the POS device's database on an expo-sqlite connection and brings its
 * schema up to date. Takes the connection rather than opening it, so this module
 * never loads expo-sqlite itself; the app calls
 * `openDeviceDatabase(await openDatabaseAsync("openkedai.db"))`.
 */
export async function openDeviceDatabase(client: SQLiteDatabase): Promise<DeviceDatabase> {
  client.execSync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const db = drizzle(client);
  // Asynchronous, so the web build never times out a long migration.
  await runMigrations(db, (script) => client.execAsync(script));
  return { db, events: createDrizzleEventStore(db) };
}
