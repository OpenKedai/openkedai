import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope, versioned } from "./columns";

/** A part of the floor plan (ADR 0025), e.g. Indoor, Patio, Upstairs. */
export const areas = sqliteTable(
  "areas",
  {
    id: text("id").primaryKey(),
    ...scope(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    ...versioned(),
  },
  (table) => [index("areas_outlet_idx").on(table.tenantId, table.outletId)],
);

/** A table customers sit at. Orders keep its name as it was, so renaming one changes no order. */
export const diningTables = sqliteTable(
  "dining_tables",
  {
    id: text("id").primaryKey(),
    ...scope(),
    /** Null for a table in no area. */
    areaId: text("area_id").references(() => areas.id),
    /** As shown and printed, e.g. `5` or `P2`. */
    name: text("name").notNull(),
    /** How many seats, for splitting by seat. */
    seats: integer("seats").notNull().default(4),
    sortOrder: integer("sort_order").notNull().default(0),
    ...versioned(),
  },
  (table) => [index("dining_tables_outlet_idx").on(table.tenantId, table.outletId)],
);
