import { SALES_CHANNELS, type SalesChannel, type ScaleRule } from "@openkedai/core";
import type { Locale } from "@openkedai/i18n";

/** The outlet as Shop settings edits it (`GET /api/admin/outlet`). */
export type RegisterMode = "restaurant" | "retail";
export type StaffRole = "owner" | "manager" | "cashier";
export type Channel = SalesChannel;
export type Pricing = "exclusive" | "inclusive";
export type Outlet = {
  name: string;
  code: string;
  address: string;
  phone: string;
  taxRegistrationNumber: string | null;
  pricing: Pricing;
  channelPricing: Partial<Record<Channel, Pricing>>;
  serviceChargeBasisPoints: number;
  serviceChargeBase: "before_tax" | "after_tax";
  serviceChargeChannels: Channel[];
  cashRoundingIncrement: number | null;
  receiptHeader: string;
  receiptFooter: string;
  receiptLanguage: Locale;
  receiptSecondLanguage: Locale | null;
  kitchenLanguage: Locale | null;
  shiftBlindClose: boolean;
  duitNowQr: string | null;
  /** ADR 0038: which register devices show, and new items' defaults. */
  registerMode: RegisterMode;
  /** The lowest role that may type a price at the till. */
  openPriceRole: StaffRole;
  /** ADR 0039: how the tills read labels printed by a shop scale; none means off. */
  scaleBarcodes: ScaleRule[];
  /** ADR 0040: the till's notice when a tracked item at or below zero is added. */
  warnOutOfStock: boolean;
  /** The lowest role that may receive, adjust and count stock. */
  stockRole: StaffRole;
};
export type OutletData = { outlet: Outlet; defaults: { cashRoundingIncrement: number } };

export const CHANNELS: readonly Channel[] = SALES_CHANNELS;
/** Channels that may price differently from the menu: every one but dine-in, the menu's own. */
export const PRICED_CHANNELS: readonly Channel[] = CHANNELS.filter(
  (channel) => channel !== "dine_in",
);
/** What this page edits; the outlet's other columns (id, version…) are the hub's. */
export const EDITABLE = [
  "name",
  "code",
  "address",
  "phone",
  "taxRegistrationNumber",
  "pricing",
  "channelPricing",
  "serviceChargeBasisPoints",
  "serviceChargeBase",
  "serviceChargeChannels",
  "cashRoundingIncrement",
  "receiptHeader",
  "receiptFooter",
  "receiptLanguage",
  "receiptSecondLanguage",
  "kitchenLanguage",
  "shiftBlindClose",
  "duitNowQr",
  "registerMode",
  "openPriceRole",
  "scaleBarcodes",
  "warnOutOfStock",
  "stockRole",
] as const satisfies readonly (keyof Outlet)[];
