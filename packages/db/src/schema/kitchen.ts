import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope, versioned } from "./columns";

/**
 * A kitchen display station (ADR 0026), e.g. Grill or Drinks: the items of its categories
 * show on its screens. No categories means every item, for a pass or a small kitchen.
 */
export const kitchenStations = sqliteTable(
  "kitchen_stations",
  {
    id: text("id").primaryKey(),
    ...scope(),
    name: text("name").notNull(),
    categoryIds: text("category_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** A ticket turns amber after this many minutes, and red after `lateMinutes`. */
    warnMinutes: integer("warn_minutes").notNull().default(10),
    lateMinutes: integer("late_minutes").notNull().default(20),
    /** Take a paid order's tickets off the screens: for shops that serve before the guests pay. */
    clearWhenPaid: integer("clear_when_paid", { mode: "boolean" }).notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    ...versioned(),
  },
  (table) => [index("kitchen_stations_outlet_idx").on(table.tenantId, table.outletId)],
);
