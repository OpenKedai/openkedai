import { describe, expect, it } from "vitest";
import {
  barcodeRowSchema,
  catalogRowsSchema,
  outletRowSchema,
  productRowSchema,
} from "./catalog-schema";

const versioned = { version: 1, updatedAt: "2026-12-01T00:00:00.000Z", archivedAt: null };

const outlet = {
  id: "kl1",
  tenantId: "t1",
  code: "KL1",
  name: "Kedai",
  address: "",
  phone: "",
  country: "MY",
  taxRegistrationNumber: null,
  pricing: "exclusive",
  channelPricing: {},
  serviceChargeBasisPoints: 1000,
  serviceChargeBase: "before_tax",
  serviceChargeChannels: ["dine_in"],
  cashRoundingIncrement: null,
  receiptHeader: "",
  receiptFooter: "",
  shiftBlindClose: false,
  duitNowQr: null,
  ...versioned,
};

const product = {
  id: "p1",
  tenantId: "t1",
  outletId: "kl1",
  categoryId: null,
  name: "Milo 1kg",
  price: 2990,
  taxCode: "NT",
  serviceCharge: false,
  sendToKitchen: false,
  sortOrder: 0,
  modifierGroupIds: [],
  ...versioned,
};

describe("catalog rows (ADR 0038)", () => {
  it("reads an outlet row without the new fields with their defaults", () => {
    expect(outletRowSchema.parse(outlet)).toMatchObject({
      registerMode: "restaurant",
      openPriceRole: "cashier",
    });
  });

  it("takes retail in the outlet's channel settings and its register mode", () => {
    const parsed = outletRowSchema.parse({
      ...outlet,
      channelPricing: { retail: "inclusive" },
      serviceChargeChannels: ["dine_in", "retail"],
      registerMode: "retail",
      openPriceRole: "manager",
    });
    expect(parsed).toMatchObject({ registerMode: "retail", openPriceRole: "manager" });
    expect(() => outletRowSchema.parse({ ...outlet, registerMode: "kiosk" })).toThrow();
  });

  it("reads a product row without a SKU or open price, and checks the SKU's length", () => {
    expect(productRowSchema.parse(product)).toMatchObject({ sku: null, openPrice: false });
    expect(productRowSchema.parse({ ...product, sku: "M1", openPrice: true })).toMatchObject({
      sku: "M1",
      openPrice: true,
    });
    expect(() => productRowSchema.parse({ ...product, sku: "x".repeat(41) })).toThrow();
    // The id of custom amount lines is never a product's.
    expect(() => productRowSchema.parse({ ...product, id: "custom" })).toThrow();
  });

  it("checks barcode rows and defaults the list for rows without it", () => {
    const row = {
      id: "kl1:4006381333931",
      tenantId: "t1",
      outletId: "kl1",
      productId: "p1",
      code: "4006381333931",
      ...versioned,
    };
    expect(barcodeRowSchema.parse(row)).toEqual(row);
    expect(() => barcodeRowSchema.parse({ ...row, code: "" })).toThrow();
    expect(() => barcodeRowSchema.parse({ ...row, code: "x".repeat(49) })).toThrow();
    // The id is the outlet and the code, the rule that keeps one code on one product.
    expect(() => barcodeRowSchema.parse({ ...row, code: "9556001234568" })).toThrow();
    expect(() => barcodeRowSchema.parse({ ...row, outletId: "kl2" })).toThrow();
    const rows = catalogRowsSchema.parse({
      outlets: [outlet],
      categories: [],
      modifierGroups: [],
      products: [product],
      modifiers: [],
      staff: [],
      devices: [],
    });
    expect(rows.barcodes).toEqual([]);
  });
});

describe("catalog rows (ADR 0039)", () => {
  it("reads a product row without a unit, tare or scale code as one sold by the piece", () => {
    expect(productRowSchema.parse(product)).toMatchObject({ unit: null, tare: 0, scaleCode: null });
  });

  it("reads a weighed product and checks its unit, tare and scale code", () => {
    const weighed = { ...product, unit: "kg", tare: 15, scaleCode: 1234 };
    expect(productRowSchema.parse(weighed)).toMatchObject({
      unit: "kg",
      tare: 15,
      scaleCode: 1234,
    });
    for (const bad of [
      { unit: "g" },
      { tare: -1 },
      { tare: 1_000_001 },
      { scaleCode: 0 },
      { scaleCode: 1_000_000 },
    ]) {
      expect(productRowSchema.safeParse({ ...weighed, ...bad }).success).toBe(false);
    }
  });

  it("reads an outlet row without scale rules as none, and checks the rules", () => {
    expect(outletRowSchema.parse(outlet).scaleBarcodes).toEqual([]);
    const rule = { prefix: "22", embedded: "weight", layout: "PPIIIIIVVVVVC", decimals: 3 };
    expect(outletRowSchema.parse({ ...outlet, scaleBarcodes: [rule] }).scaleBarcodes).toEqual([
      rule,
    ]);
    for (const bad of [
      { prefix: "04" },
      { layout: "PPIIIIIIIVVVC" },
      { embedded: "price", decimals: 3 },
      { decimals: 4 },
    ]) {
      const parsed = outletRowSchema.safeParse({ ...outlet, scaleBarcodes: [{ ...rule, ...bad }] });
      expect(parsed.success).toBe(false);
    }
    const eleven = Array.from({ length: 11 }, () => rule);
    expect(outletRowSchema.safeParse({ ...outlet, scaleBarcodes: eleven }).success).toBe(false);
  });
});
