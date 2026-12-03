import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope, versioned } from "./columns";

export type StaffRole = "owner" | "manager" | "cashier";

export const staff = sqliteTable(
  "staff",
  {
    id: text("id").primaryKey(),
    ...scope(),
    name: text("name").notNull(),
    role: text("role").$type<StaffRole>().notNull(),
    /** PBKDF2-SHA256 of the PIN; never the PIN itself. */
    pinHash: text("pin_hash").notNull(),
    pinSalt: text("pin_salt").notNull(),
    pinIterations: integer("pin_iterations").notNull(),
    ...versioned(),
  },
  (table) => [index("staff_outlet_idx").on(table.tenantId, table.outletId)],
);
