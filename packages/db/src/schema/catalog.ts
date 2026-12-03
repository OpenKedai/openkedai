import type { MeasureUnit } from "@openkedai/core";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope, versioned } from "./columns";

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    ...scope(),
    name: text("name").notNull(),
    /** A colour for the category button, e.g. `#F59E0B`. */
    color: text("color"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...versioned(),
  },
  (table) => [index("categories_outlet_idx").on(table.tenantId, table.outletId)],
);

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    ...scope(),
    categoryId: text("category_id").references(() => categories.id),
    name: text("name").notNull(),
    /** Integer sen. Whether it includes tax depends on the outlet's pricing. */
    price: integer("price").notNull(),
    /** A tax code from the country pack, e.g. `SR6`. */
    taxCode: text("tax_code").notNull(),
    serviceCharge: integer("service_charge", { mode: "boolean" }).notNull().default(true),
    /** Whether a kitchen ticket is printed for this item. */
    sendToKitchen: integer("send_to_kitchen", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    /**
     * The shop's own code (ADR 0038), up to 40 characters; unique per outlet among active
     * products without regard to case, checked when saved (no index: a sync never fails on it).
     */
    sku: text("sku"),
    /** Adding it asks for the price at the till; `price` is only a suggestion (ADR 0038). */
    openPrice: integer("open_price", { mode: "boolean" }).notNull().default(false),
    /** Sold by weight or length (ADR 0039): `price` is per unit; null: by the piece. */
    unit: text("unit").$type<MeasureUnit>(),
    /** Thousandths of `unit` a gross reading is reduced by at the till. */
    tare: integer("tare").notNull().default(0),
    /**
     * The scale's item code (PLU), 1–999,999 (ADR 0039); unique per outlet among active
     * products, checked when saved (no unique index: a sync never fails on it).
     */
    scaleCode: integer("scale_code"),
    /** Shows stock, warns and appears in stock pages (ADR 0040); stock is counted either way. */
    trackStock: integer("track_stock", { mode: "boolean" }).notNull().default(false),
    /** Thousandths; at or below it the product is low (ADR 0040). */
    lowStock: integer("low_stock"),
    /**
     * The product this one is a variant of (ADR 0040), one level only. No foreign key: a sync
     * never fails on it, and readers treat a missing, archived or nested parent as none.
     */
    parentId: text("parent_id"),
    /** "Red / L": how the variant picker names it. */
    variantLabel: text("variant_label"),
    ...versioned(),
  },
  (table) => [
    index("products_category_idx").on(table.categoryId),
    index("products_parent_idx").on(table.parentId),
    index("products_sku_idx").on(table.outletId, table.sku),
    index("products_scale_code_idx").on(table.outletId, table.scaleCode),
  ],
);

/**
 * A product's barcodes (ADR 0038), one synced row per code. The id is `<outletId>:<code>`, so
 * two devices giving one code to two products write the same row and the first to reach the
 * hub wins: a code belongs to one product per outlet by construction. Removing a code archives
 * its row. No unique index: a sync must never fail on a constraint.
 */
export const productBarcodes = sqliteTable(
  "product_barcodes",
  {
    id: text("id").primaryKey(),
    ...scope(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    /** Normalised by core's `normalizeCode`. */
    code: text("code").notNull(),
    ...versioned(),
  },
  (table) => [
    index("product_barcodes_code_idx").on(table.outletId, table.code),
    index("product_barcodes_product_idx").on(table.productId),
  ],
);

export const modifierGroups = sqliteTable("modifier_groups", {
  id: text("id").primaryKey(),
  ...scope(),
  name: text("name").notNull(),
  /** How many modifiers must / may be picked from this group. */
  minSelect: integer("min_select").notNull().default(0),
  maxSelect: integer("max_select").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  ...versioned(),
});

export const modifiers = sqliteTable(
  "modifiers",
  {
    id: text("id").primaryKey(),
    ...scope(),
    groupId: text("group_id")
      .notNull()
      .references(() => modifierGroups.id),
    name: text("name").notNull(),
    /** Integer sen; may be negative ("no egg"). */
    price: integer("price").notNull().default(0),
    /** Charged per unit of the item (default) or once per line. */
    per: text("per").$type<"unit" | "line">().notNull().default("unit"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...versioned(),
  },
  (table) => [index("modifiers_group_idx").on(table.groupId)],
);

export const productModifierGroups = sqliteTable(
  "product_modifier_groups",
  {
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    groupId: text("group_id")
      .notNull()
      .references(() => modifierGroups.id),
    tenantId: text("tenant_id").notNull(),
    outletId: text("outlet_id").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.productId, table.groupId] })],
);
