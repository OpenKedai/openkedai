import type { StockRowKind } from "@openkedai/core";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope } from "./columns";

/**
 * Stock on hand per outlet and product (ADR 0040): the stock projection's levels, local to
 * this database and never synced. Every device and the hub build the same rows from the same
 * events.
 */
export const stockLevels = sqliteTable(
  "stock_levels",
  {
    ...scope(),
    productId: text("product_id").notNull(),
    /** Thousandths. */
    onHand: integer("on_hand").notNull(),
    /**
     * The event cursor of the projection batch that last changed this row, so a batch cut short
     * and run again never adds its change twice.
     */
    appliedThrough: integer("applied_through").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.outletId, table.productId] })],
);

/** One row per product movement (core's `StockRow`), local and never synced. */
export const stockHistory = sqliteTable(
  "stock_history",
  {
    id: text("id").primaryKey(),
    ...scope(),
    productId: text("product_id").notNull(),
    kind: text("kind").$type<StockRowKind>().notNull(),
    delta: integer("delta").notNull(),
    quantity: integer("quantity").notNull(),
    expected: integer("expected"),
    reason: text("reason"),
    note: text("note"),
    reference: text("reference"),
    supplier: text("supplier"),
    staffId: text("staff_id").notNull(),
    deviceId: text("device_id"),
    eventId: text("event_id"),
    orderId: text("order_id"),
    occurredAt: text("occurred_at").notNull(),
  },
  (table) => [
    index("stock_history_product_idx").on(table.outletId, table.productId, table.occurredAt),
    index("stock_history_order_idx").on(table.orderId),
  ],
);

/** A device's stock take in progress, before it is finished as `stock.counted` events. */
export const stockTakeLines = sqliteTable(
  "stock_take_lines",
  {
    takeId: text("take_id").notNull(),
    ...scope(),
    productId: text("product_id").notNull(),
    counted: integer("counted").notNull(),
    expected: integer("expected").notNull(),
    countedAt: text("counted_at").notNull(),
    staffId: text("staff_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.takeId, table.productId] })],
);

/**
 * A product's current cost (ADR 0040). Hub only: never in catalog rows, events or plugin
 * answers, so no device ever receives it.
 */
export const productCosts = sqliteTable("product_costs", {
  productId: text("product_id").primaryKey(),
  ...scope(),
  /** Sen per piece, or per kg, l or m. */
  cost: integer("cost").notNull(),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by").notNull(),
});

/** Every change of a product's cost (hub only), for the history and a later average cost. */
export const productCostChanges = sqliteTable(
  "product_cost_changes",
  {
    id: text("id").primaryKey(),
    ...scope(),
    productId: text("product_id").notNull(),
    cost: integer("cost").notNull(),
    source: text("source").$type<"form" | "import" | "receipt">().notNull(),
    /** The `stock.received` event the cost came with. */
    eventId: text("event_id"),
    staffId: text("staff_id").notNull(),
    at: text("at").notNull(),
  },
  (table) => [index("product_cost_changes_product_idx").on(table.productId, table.at)],
);
