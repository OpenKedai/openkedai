import type { PrinterProfile } from "@openkedai/escpos";
import type {
  PrinterConnection,
  PrinterRole,
  PrintJobKind,
  PrintJobStatus,
} from "@openkedai/printer";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { scope } from "./columns";

/** Printers this device prints to. Device-local: another device may reach different printers. */
export const printers = sqliteTable("printers", {
  id: text("id").primaryKey(),
  ...scope(),
  deviceId: text("device_id").notNull(),
  name: text("name").notNull(),
  connection: text("connection", { mode: "json" }).$type<PrinterConnection>().notNull(),
  profile: text("profile", { mode: "json" }).$type<PrinterProfile>().notNull(),
  roles: text("roles", { mode: "json" }).$type<PrinterRole[]>().notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  updatedAt: text("updated_at").notNull(),
});

/** Print jobs waiting, done or failed on this device. Kept so a restart never loses a ticket. */
export const printJobs = sqliteTable(
  "print_jobs",
  {
    id: text("id").primaryKey(),
    ...scope(),
    printerId: text("printer_id").notNull(),
    kind: text("kind").$type<PrintJobKind>().notNull(),
    label: text("label").notNull(),
    /** ESC/POS bytes, base64. */
    data: text("data").notNull(),
    status: text("status").$type<PrintJobStatus>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: text("next_attempt_at").notNull(),
    lastError: text("last_error"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("print_jobs_status_idx").on(table.status, table.createdAt)],
);
