import type { BasisPoints } from "../money";

/** What service charge is calculated on: the price before tax, or after tax. */
export type ServiceChargeBase = "before_tax" | "after_tax";
export const SERVICE_CHARGE_BASES: readonly ServiceChargeBase[] = ["before_tax", "after_tax"];

/** How a tax code behaves. Only `standard` codes have a rate above zero. */
export type TaxKind = "standard" | "zero" | "exempt" | "not_taxable";
export const TAX_KINDS: readonly TaxKind[] = ["standard", "zero", "exempt", "not_taxable"];

/** Where an order is sold. `retail` is a shop's till: no table, no kitchen by default (ADR 0038). */
export type SalesChannel = "dine_in" | "takeaway" | "delivery" | "retail";
export const SALES_CHANNELS: readonly SalesChannel[] = [
  "dine_in",
  "takeaway",
  "delivery",
  "retail",
];

/** What kind of register an outlet (or one device) runs (ADR 0038). */
export type RegisterMode = "restaurant" | "retail";
export const REGISTER_MODES: readonly RegisterMode[] = ["restaurant", "retail"];

export type TaxCode = {
  code: string;
  kind: TaxKind;
  rateBasisPoints: BasisPoints;
  /** The name in the pack's own language (English for Malaysia), and the fallback. */
  name: string;
  /** The name in other languages, keyed by language tag (`ms`, `zh-Hans`). */
  names?: Record<string, string>;
  description?: string;
};

export type CashRoundingRule = {
  /** Cash amounts round to the nearest multiple of this many minor units; 1 means no rounding. */
  increment: number;
};

/**
 * Country rules as data (see ADR 0006). Shape documented by
 * `packages/country-my/schema/country-pack.schema.json`.
 */
export type CountryPack = {
  country: string;
  name: string;
  currency: { code: string; symbol: string; minorUnits: number };
  taxCodes: TaxCode[];
  /** Tax code used for every item when the outlet is not registered for tax. */
  unregisteredTaxCode: string;
  serviceCharge: {
    defaultRateBasisPoints: BasisPoints;
    taxable: false;
    /** Default base; outlets can override it. */
    base: ServiceChargeBase;
    channels: SalesChannel[];
  };
  cashRounding: CashRoundingRule;
  /** The tax code a new product starts with, by the outlet's register mode (ADR 0038). */
  productDefaults: { [mode in RegisterMode]: { taxCode: string } };
  receipt: { requiredFields: string[]; taxRegistrationLabel: string };
};
