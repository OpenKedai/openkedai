import {
  CODE_MAX_LENGTH,
  CUSTOM_PRODUCT_ID,
  MAX_MEASURED_QUANTITY,
  MAX_SCALE_CODE,
  MAX_STOCK_QUANTITY,
  MEASURE_UNITS,
  REGISTER_MODES,
  SALES_CHANNELS,
  SERVICE_CHARGE_BASES,
  SKU_MAX_LENGTH,
  scaleRuleProblem,
} from "@openkedai/core";
import { LOCALES } from "@openkedai/i18n";
import { z } from "zod";

/**
 * Shapes of the versioned rows a device and a hub exchange (ADR 0019), checked
 * on the way in so a bad row never reaches the database.
 */

const id = z.string().min(1).max(64);
const name = z.string().max(200);
const int = z.number().int();
const timestamp = z.string().min(1).max(40);
const versioned = {
  version: int.min(1),
  updatedAt: timestamp,
  archivedAt: timestamp.nullable(),
};
const scoped = { id, tenantId: id, outletId: id };
const pricing = z.enum(["inclusive", "exclusive"]);
const channel = z.enum(SALES_CHANNELS);

/**
 * The legal entity for e-invoicing, held by the organization (ADR 0033). Only the shape and
 * lengths are checked here; the country pack checks the values (`checkBusinessProfile`) when the
 * owner saves it.
 */
export const businessProfileSchema = z.strictObject({
  legalName: z.string().max(300),
  tin: z.string().max(20),
  idType: z.string().max(10),
  idNumber: z.string().max(30),
  activityCode: z.string().max(10),
  activity: z.string().max(300),
  email: z.string().max(320),
  address: z.strictObject({
    lines: z.array(z.string().max(150)).min(1).max(3),
    city: z.string().max(50),
    postcode: z.string().max(10),
    state: z.string().max(5),
    country: z.string().length(3),
  }),
  taxTypes: z.record(z.string().max(20), z.string().max(5)),
});

/**
 * The legal entity above the outlet (ADR 0033). A hub from before it sends none, and an older
 * app drops them. Later fields (an employer's numbers for payroll) are added as optional, like
 * any catalog column.
 */
export const organizationRowSchema = z.strictObject({
  id,
  tenantId: id,
  businessProfile: businessProfileSchema.nullable(),
  ...versioned,
});

/** How the outlet's scales print labels (ADR 0039); core's `scaleRuleProblem` has the rules. */
export const scaleRuleSchema = z
  .strictObject({
    prefix: z.string().length(2),
    embedded: z.enum(["price", "weight"]),
    layout: z.string().length(13),
    decimals: int.min(0).max(3),
  })
  .refine((rule) => scaleRuleProblem(rule) === undefined, "Not a scale label rule");

export const outletRowSchema = z.strictObject({
  id,
  tenantId: id,
  code: z.string().min(1).max(10),
  name,
  address: z.string().max(500),
  phone: z.string().max(50),
  country: z.string().length(2),
  taxRegistrationNumber: z.string().max(50).nullable(),
  pricing,
  channelPricing: z.partialRecord(channel, pricing),
  serviceChargeBasisPoints: int.min(0).max(10_000),
  serviceChargeBase: z.enum(SERVICE_CHARGE_BASES),
  serviceChargeChannels: z.array(channel),
  cashRoundingIncrement: int.min(1).nullable(),
  receiptHeader: z.string().max(1000),
  receiptFooter: z.string().max(1000),
  // Added in M8: rows from older apps don't have them.
  receiptLanguage: z.enum(LOCALES).default("en"),
  receiptSecondLanguage: z.enum(LOCALES).nullable().default(null),
  kitchenLanguage: z.enum(LOCALES).nullable().default(null),
  shiftBlindClose: z.boolean(),
  // A small image as a data URI.
  duitNowQr: z.string().max(500_000).nullable(),
  // Added for MyInvois: rows from older apps don't have it. Since ADR 0033 a copy of the
  // organization's, for older apps.
  businessProfile: businessProfileSchema.nullable().default(null),
  // Added with organizations (ADR 0033): null from a hub from before, and devices don't send it.
  organizationId: id.nullable().default(null),
  // Added with ADR 0038 (API 2).
  registerMode: z.enum(REGISTER_MODES).default("restaurant"),
  openPriceRole: z.enum(["owner", "manager", "cashier"]).default("cashier"),
  // Added with ADR 0039 (API 2).
  scaleBarcodes: z.array(scaleRuleSchema).max(10).default([]),
  // Added with ADR 0040: older apps drop them.
  warnOutOfStock: z.boolean().default(true),
  stockRole: z.enum(["owner", "manager", "cashier"]).default("manager"),
  ...versioned,
});

export const categoryRowSchema = z.strictObject({
  ...scoped,
  name,
  color: z.string().max(20).nullable(),
  sortOrder: int,
  ...versioned,
});

export const productRowSchema = z.strictObject({
  ...scoped,
  // The id of custom amount lines (ADR 0038) is never a product's.
  id: id.refine((value) => value !== CUSTOM_PRODUCT_ID, "Reserved product id"),
  categoryId: id.nullable(),
  name,
  price: int.min(0),
  taxCode: z.string().min(1).max(20),
  serviceCharge: z.boolean(),
  sendToKitchen: z.boolean(),
  sortOrder: int,
  // Added with ADR 0038 (API 2).
  sku: z.string().max(SKU_MAX_LENGTH).nullable().default(null),
  openPrice: z.boolean().default(false),
  // Added with ADR 0039 (API 2).
  unit: z.enum(MEASURE_UNITS).nullable().default(null),
  tare: int.min(0).max(MAX_MEASURED_QUANTITY).default(0),
  scaleCode: int.min(1).max(MAX_SCALE_CODE).nullable().default(null),
  // Added with ADR 0040: older apps drop them.
  trackStock: z.boolean().default(false),
  lowStock: int.min(0).max(MAX_STOCK_QUANTITY).nullable().default(null),
  parentId: id.nullable().default(null),
  variantLabel: z.string().max(60).nullable().default(null),
  ...versioned,
  modifierGroupIds: z.array(id).max(50),
});

/**
 * The most barcode rows a catalog carries, archived ones included (ADR 0038). Whatever writes
 * barcodes in bulk (the product import) stays under it, or devices could no longer read the
 * catalog.
 */
export const MAX_CATALOG_BARCODES = 50_000;

/**
 * One barcode of a product (ADR 0038): its id is `<outletId>:<code>`, which is what keeps one code
 * on one product, so a row whose id says otherwise is refused.
 */
export const barcodeRowSchema = z
  .strictObject({
    id: z.string().min(1).max(120),
    tenantId: id,
    outletId: id,
    productId: id,
    code: z.string().min(1).max(CODE_MAX_LENGTH),
    ...versioned,
  })
  .refine((row) => row.id === `${row.outletId}:${row.code}`, {
    message: "A barcode row's id is its outlet and code",
    path: ["id"],
  });

export const modifierGroupRowSchema = z.strictObject({
  ...scoped,
  name,
  minSelect: int.min(0),
  maxSelect: int.min(1),
  sortOrder: int,
  ...versioned,
});

export const modifierRowSchema = z.strictObject({
  ...scoped,
  groupId: id,
  name,
  price: int,
  per: z.enum(["unit", "line"]),
  sortOrder: int,
  ...versioned,
});

export const staffRowSchema = z.strictObject({
  ...scoped,
  name,
  role: z.enum(["owner", "manager", "cashier"]),
  pinHash: z.string().min(1).max(200),
  pinSalt: z.string().min(1).max(200),
  pinIterations: int.min(1),
  ...versioned,
});

export const areaRowSchema = z.strictObject({
  ...scoped,
  name,
  sortOrder: int,
  ...versioned,
});

export const tableRowSchema = z.strictObject({
  ...scoped,
  areaId: id.nullable(),
  name: z.string().min(1).max(20),
  seats: int.min(1).max(99),
  sortOrder: int,
  ...versioned,
});

export const stationRowSchema = z.strictObject({
  ...scoped,
  name: z.string().min(1).max(40),
  categoryIds: z.array(id).max(200),
  warnMinutes: int.min(1).max(240),
  lateMinutes: int.min(1).max(240),
  // Added after M11: rows from older apps don't have it.
  clearWhenPaid: z.boolean().default(false),
  sortOrder: int,
  ...versioned,
});

const ask = z.enum(["none", "optional", "required"]);

export const tenderRowSchema = z.strictObject({
  ...scoped,
  name: z.string().min(1).max(60),
  method: z.enum(["card", "qr", "ewallet", "other"]),
  reference: ask,
  last4: ask,
  sortOrder: int,
  ...versioned,
});

export const deviceInfoSchema = z.strictObject({
  ...scoped,
  code: z.string().min(1).max(10),
  name,
  createdAt: timestamp,
});

export const catalogRowsSchema = z.strictObject({
  // Added with ADR 0033: hubs from before don't send them. A hub ignores a device's.
  organizations: z.array(organizationRowSchema).max(50).default([]),
  outlets: z.array(outletRowSchema).max(50),
  categories: z.array(categoryRowSchema).max(1000),
  modifierGroups: z.array(modifierGroupRowSchema).max(1000),
  products: z.array(productRowSchema).max(10_000),
  // Added with ADR 0038 (API 2).
  barcodes: z.array(barcodeRowSchema).max(MAX_CATALOG_BARCODES).default([]),
  modifiers: z.array(modifierRowSchema).max(10_000),
  staff: z.array(staffRowSchema).max(1000),
  // Added in M10 (ADR 0025): rows from older apps don't have them.
  areas: z.array(areaRowSchema).max(100).default([]),
  tables: z.array(tableRowSchema).max(1000).default([]),
  // Added in M11 (ADR 0026).
  stations: z.array(stationRowSchema).max(50).default([]),
  // Added in M12.
  tenders: z.array(tenderRowSchema).max(50).default([]),
  devices: z.array(deviceInfoSchema).max(200),
});

/** ADR 0040's columns and their defaults: a hub reads a column left out as its default. */
const STOCK_DEFAULTS = {
  products: { trackStock: false, lowStock: null, parentId: null, variantLabel: null },
  outlets: { warnOutOfStock: true, stockRole: "manager" },
} as const;

/** A row without the columns that hold their default (ADR 0040). */
function withoutDefaults<R extends object>(row: R, defaults: Record<string, unknown>): R {
  const copy = { ...row } as Record<string, unknown>;
  for (const [key, value] of Object.entries(defaults)) {
    if (key in copy && copy[key] === value) delete copy[key];
  }
  return copy as R;
}

/**
 * Catalog rows as a device sends them to a hub, when moving a shop there or pushing changes:
 * without organizations or the outlets' `organizationId` (ADR 0033). Only the hub changes them,
 * and a hub from before ADR 0033 would refuse them as fields it doesn't know. ADR 0040's columns
 * are left out where they hold their default, so a shop that doesn't use stock syncs with a hub
 * from before M16, which refuses fields it doesn't know; the app sends other values only to a hub
 * listing the `stock` feature.
 */
export function catalogForHub(rows: {
  organizations?: unknown;
  outlets: readonly { organizationId?: unknown; [column: string]: unknown }[];
  products?: readonly object[];
}): { outlets: object[]; [table: string]: unknown } {
  const { organizations: _organizations, ...rest } = rows;
  return {
    ...rest,
    outlets: rows.outlets.map(({ organizationId: _link, ...outlet }) =>
      withoutDefaults(outlet, STOCK_DEFAULTS.outlets),
    ),
    ...(rows.products && {
      products: rows.products.map((product) => withoutDefaults(product, STOCK_DEFAULTS.products)),
    }),
  };
}
