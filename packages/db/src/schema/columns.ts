import { integer, text } from "drizzle-orm/sqlite-core";

/** Every row carries its tenant and outlet (ADR 0005), even with one of each. */
export const scope = () => ({
  tenantId: text("tenant_id").notNull(),
  outletId: text("outlet_id").notNull(),
});

/**
 * Catalog rows are versioned CRUD, not events. `version` goes up on every change
 * and `archivedAt` hides a row without deleting it, so a hub can sync changes.
 */
export const versioned = () => ({
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
  archivedAt: text("archived_at"),
});
