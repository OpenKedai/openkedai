import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope } from "./columns";

/**
 * QR table ordering (ADR 0028): a shop's settings, kept by the hub only. Off by default; the
 * hub serves the customer page only while `enabled` and it has an `https://` public address.
 */
export const guestSettings = sqliteTable(
  "guest_settings",
  {
    ...scope(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    /** The owner's pause switch: the menu still shows, but nothing can be sent. */
    paused: integer("paused", { mode: "boolean" }).notNull().default(false),
    /** Requests go to the kitchen without staff, but only for parties staff seated. */
    autoAccept: integer("auto_accept", { mode: "boolean" }).notNull().default(false),
    /** With permanent table codes: requests only while staff have an order open there. */
    openTablesOnly: integer("open_tables_only", { mode: "boolean" }).notNull().default(false),
    /** Guests see their party's running bill (items and total). */
    showBill: integer("show_bill", { mode: "boolean" }).notNull().default(false),
    /** `table`: a permanent code on each table; `sitting`: a slip printed for each party. */
    codes: text("codes").$type<GuestCodes>().notNull().default("table"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.outletId] })],
);

export type GuestCodes = "table" | "sitting";

/**
 * One group's visit (ADR 0028). QR requests belong to the party at the table, and a party sees
 * only its own requests and bill. A later queue adds parties that wait before they sit.
 */
export const parties = sqliteTable(
  "parties",
  {
    id: text("id").primaryKey(),
    ...scope(),
    /** The table it sits at; null for a party still waiting (a queue, later). */
    tableId: text("table_id"),
    status: text("status").$type<PartyStatus>().notNull(),
    /** Who started it: a guest's first request (`qr`) or staff printing a code (`staff`). */
    source: text("source").$type<PartySource>().notNull(),
    /** Its orders, oldest first: the ones its requests went into, or the table's open order. */
    orderIds: text("order_ids", { mode: "json" }).$type<string[]>().notNull().default([]),
    /**
     * Orders already open at the table when staff seated it as new guests: another group's, so
     * never this party's, even with no order of its own yet.
     */
    otherOrderIds: text("other_order_ids", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    openedAt: text("opened_at").notNull(),
    lastActivityAt: text("last_activity_at").notNull(),
    closedAt: text("closed_at"),
  },
  (table) => [index("parties_table_idx").on(table.tenantId, table.tableId, table.status)],
);

/** `seated` now; a queue will add `waiting`, `called`, `left` and `no_show` before it. */
export type PartyStatus = "seated" | "closed";
export type PartySource = "qr" | "staff";

/** One line of a guest's request, priced by the hub from its own catalog. */
export type GuestRequestLine = {
  productId: string;
  name: string;
  /** Integer sen, as on the menu. */
  unitPrice: number;
  quantity: number;
  modifiers: { modifierId: string; name: string; price: number; per: "unit" | "line" }[];
  note?: string;
  /** Integer sen: the line before tax, service charge and discounts. */
  amount: number;
};

export type GuestRequestStatus = "waiting" | "accepted" | "rejected" | "cancelled" | "expired";

/** What a guest's phone sent: held until staff accept it (or auto-accept does). */
export const guestRequests = sqliteTable(
  "guest_requests",
  {
    id: text("id").primaryKey(),
    ...scope(),
    partyId: text("party_id").notNull(),
    tableId: text("table_id").notNull(),
    status: text("status").$type<GuestRequestStatus>().notNull(),
    lines: text("lines", { mode: "json" }).$type<GuestRequestLine[]>().notNull(),
    /** Integer sen: the lines added up, before tax and service charge. */
    total: integer("total").notNull(),
    createdAt: text("created_at").notNull(),
    decidedAt: text("decided_at"),
    /** The staff member who accepted or rejected it (the hub's QR device when automatic). */
    decidedBy: text("decided_by"),
    /** Accepted: the order and the lines it became. */
    orderId: text("order_id"),
    lineIds: text("line_ids", { mode: "json" }).$type<string[]>(),
    auto: integer("auto", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    index("guest_requests_party_idx").on(table.tenantId, table.partyId),
    index("guest_requests_status_idx").on(table.tenantId, table.status),
  ],
);
