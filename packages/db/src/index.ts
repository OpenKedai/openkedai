/**
 * @openkedai/db
 *
 * Database schema, migrations, repositories and the event store, shared by the
 * POS app (expo-sqlite) and the server (better-sqlite3). Node-only code lives in
 * `@openkedai/db/better-sqlite3`.
 */
export { createDrizzleEventStore, type SqliteDatabase } from "./event-store/drizzle";
export type { AppendResult, EventStore } from "./event-store/types";
export { LATEST_MIGRATION, runMigrations } from "./migrate";
export * from "./repos";
export type {
  GuestCodes,
  GuestRequestLine,
  GuestRequestStatus,
  PartySource,
  PartyStatus,
  StaffRole,
} from "./schema";
export * as schema from "./schema";
export * from "./stock";
