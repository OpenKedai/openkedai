import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * The event log (ADR 0004). Append-only: triggers in the migrations reject
 * UPDATE and DELETE. `seq` is this database's insertion order, used as a sync
 * cursor; `id` (a ULID) is the event's identity everywhere.
 */
export const events = sqliteTable(
  "events",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    id: text("id").notNull().unique(),
    type: text("type").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    tenantId: text("tenant_id").notNull(),
    outletId: text("outlet_id").notNull(),
    deviceId: text("device_id").notNull(),
    staffId: text("staff_id").notNull(),
    orderId: text("order_id"),
    /** Copied from `payload.shiftId` (shift events, payments, closes, refunds) for shift reports. */
    shiftId: text("shift_id"),
    deviceSeq: integer("device_seq").notNull(),
    occurredAt: text("occurred_at").notNull(),
    receivedAt: text("received_at"),
    payload: text("payload", { mode: "json" }).notNull(),
  },
  (table) => [
    index("events_order_id_idx").on(table.orderId),
    index("events_shift_id_idx").on(table.shiftId),
    index("events_device_seq_idx").on(table.deviceId, table.deviceSeq),
    // Open and recently closed orders (the floor plan, recent receipts).
    index("events_type_idx").on(table.type, table.occurredAt),
  ],
);
