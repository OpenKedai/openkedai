import type {
  BusinessProfile,
  PricingMode,
  RegisterMode,
  SalesChannel,
  ScaleRule,
  ServiceChargeBase,
} from "@openkedai/core";
import type { Locale } from "@openkedai/i18n";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { versioned } from "./columns";
import type { StaffRole } from "./staff";

/** An outlet and its settings. Pack defaults apply where a setting is null. */
export const outlets = sqliteTable("outlets", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  /** Short code used in receipt numbers, e.g. `KL1`. */
  code: text("code").notNull(),
  name: text("name").notNull(),
  address: text("address").notNull().default(""),
  phone: text("phone").notNull().default(""),
  /** Country pack, e.g. `MY`. */
  country: text("country").notNull(),
  /** SST registration number; null when the outlet is not registered (all items use the pack's unregistered code). */
  taxRegistrationNumber: text("tax_registration_number"),
  pricing: text("pricing").$type<PricingMode>().notNull().default("exclusive"),
  /** Overrides of `pricing` per sales channel, e.g. inclusive prices for delivery. */
  channelPricing: text("channel_pricing", { mode: "json" })
    .$type<Partial<Record<SalesChannel, PricingMode>>>()
    .notNull()
    .default({}),
  serviceChargeBasisPoints: integer("service_charge_basis_points").notNull().default(0),
  serviceChargeBase: text("service_charge_base")
    .$type<ServiceChargeBase>()
    .notNull()
    .default("before_tax"),
  serviceChargeChannels: text("service_charge_channels", { mode: "json" })
    .$type<SalesChannel[]>()
    .notNull()
    .default(["dine_in"]),
  /** Overrides the pack's cash rounding increment (in sen); null uses the pack. */
  cashRoundingIncrement: integer("cash_rounding_increment"),
  receiptHeader: text("receipt_header").notNull().default(""),
  receiptFooter: text("receipt_footer").notNull().default(""),
  /** The language receipts print in (ADR 0021). */
  receiptLanguage: text("receipt_language").$type<Locale>().notNull().default("en"),
  /** A second language for receipt labels ("Total / Jumlah"); null prints one. */
  receiptSecondLanguage: text("receipt_second_language").$type<Locale>(),
  /** The language of kitchen tickets; null uses the receipt language. */
  kitchenLanguage: text("kitchen_language").$type<Locale>(),
  /**
   * Blind close: staff count the drawer without seeing the expected cash, and the
   * variance shows only on the Z-report. Off by default.
   */
  shiftBlindClose: integer("shift_blind_close", { mode: "boolean" }).notNull().default(false),
  /** The merchant's static DuitNow QR, as an image data URI. */
  duitNowQr: text("duitnow_qr"),
  /**
   * A copy of the organization's business profile, kept for releases from before ADR 0033,
   * which read it here. The organization's is the one that counts.
   */
  businessProfile: text("business_profile", { mode: "json" }).$type<BusinessProfile>(),
  /** The legal entity that owns this outlet (ADR 0033); null only in a row from an older release. */
  organizationId: text("organization_id"),
  /** The register devices show and the defaults of new products (ADR 0038). */
  registerMode: text("register_mode").$type<RegisterMode>().notNull().default("restaurant"),
  /** The lowest role that may enter a price at the till: open price, custom amount (ADR 0038). */
  openPriceRole: text("open_price_role").$type<StaffRole>().notNull().default("cashier"),
  /** How labels printed by the shop's scales are read (ADR 0039); empty: none are. */
  scaleBarcodes: text("scale_barcodes", { mode: "json" })
    .$type<ScaleRule[]>()
    .notNull()
    .default([]),
  /** A notice when a tracked product at or below zero is added (ADR 0040); never blocks a sale. */
  warnOutOfStock: integer("warn_out_of_stock", { mode: "boolean" }).notNull().default(true),
  /** The lowest role that may receive, adjust and count stock (ADR 0040). */
  stockRole: text("stock_role").$type<StaffRole>().notNull().default("manager"),
  ...versioned(),
});

/** A POS device (or the hub). Holds its counters for event and receipt numbers. */
export const devices = sqliteTable("devices", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  outletId: text("outlet_id").notNull(),
  /** Short code used in receipt numbers, e.g. `T2`. */
  code: text("code").notNull(),
  name: text("name").notNull(),
  /** Local date (YYYY-MM-DD) of the last receipt number, and that day's count. */
  receiptDate: text("receipt_date"),
  receiptSeq: integer("receipt_seq").notNull().default(0),
  createdAt: text("created_at").notNull(),
});
