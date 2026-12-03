import { sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Settings that belong to this database only and are never synced, such as
 * which tenant, outlet and device this install is, and the display language.
 */
export const localSettings = sqliteTable("local_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
