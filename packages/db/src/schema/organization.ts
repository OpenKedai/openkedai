import type { BusinessProfile } from "@openkedai/core";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { versioned } from "./columns";

/**
 * The legal entity that owns outlets (ADR 0033): the business an e-invoice names as the
 * supplier, and later the employer on payroll. Scoped to its tenant only: it sits above the
 * outlet, and one organization can own several outlets. A tenant's first organization takes the
 * tenant's id, so a device and its hub that each create it agree without exchanging it.
 */
export const organizations = sqliteTable("organizations", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  /** What e-invoicing (MyInvois) needs; null until the owner fills it in. */
  businessProfile: text("business_profile", { mode: "json" }).$type<BusinessProfile>(),
  ...versioned(),
});
