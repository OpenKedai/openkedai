import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope, versioned } from "./columns";

type Ask = "none" | "optional" | "required";

/**
 * A payment type the owner defines (M12), e.g. "Maybank card" or "DuitNow (Maybank QR)",
 * counted as one of the built-in methods. Synced like the menu.
 */
export const tenders = sqliteTable(
  "tenders",
  {
    id: text("id").primaryKey(),
    ...scope(),
    name: text("name").notNull(),
    method: text("method").$type<"card" | "qr" | "ewallet" | "other">().notNull(),
    /** Whether the cashier types an approval code or transaction id. */
    reference: text("reference").$type<Ask>().notNull().default("none"),
    /** Whether the cashier types the card's last 4 digits. */
    last4: text("last4").$type<Ask>().notNull().default("none"),
    sortOrder: integer("sort_order").notNull().default(0),
    ...versioned(),
  },
  (table) => [index("tenders_outlet_idx").on(table.tenantId, table.outletId)],
);

/**
 * One try at taking an integrated payment (ADR 0027), written before anything is asked of
 * the provider, so a restart mid-payment can ask how it ended. Never synced: each device
 * keeps its own, and the hub keeps one for the attempts it relays. Its id becomes the
 * payment's id, so a payment can't be recorded twice.
 */
export const paymentAttempts = sqliteTable(
  "payment_attempts",
  {
    id: text("id").primaryKey(),
    ...scope(),
    deviceId: text("device_id").notNull(),
    staffId: text("staff_id").notNull(),
    orderId: text("order_id").notNull(),
    partId: text("part_id"),
    tenderId: text("tender_id").notNull(),
    tenderName: text("tender_name").notNull(),
    method: text("method").$type<"card" | "qr" | "ewallet" | "other">().notNull(),
    amount: integer("amount").notNull(),
    shiftId: text("shift_id"),
    /** `pending`, `approved`, `declined`, `cancelled`, `recorded` or `abandoned`. */
    state: text("state").notNull(),
    /** The last answer about it, as JSON (core's `PaymentOutcome`). */
    outcome: text("outcome", { mode: "json" }).$type<Record<string, unknown>>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("payment_attempts_state_idx").on(table.state),
    index("payment_attempts_order_idx").on(table.orderId),
  ],
);
