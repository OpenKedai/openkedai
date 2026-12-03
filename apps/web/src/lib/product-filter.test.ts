import { describe, expect, it } from "vitest";
import { filterProducts, hasDuplicateScaleCode, hasDuplicateSku } from "./product-filter";

const products = [
  { name: "Milo Tin 1kg", sku: "mil-1000", barcodes: ["9556001000017"] },
  { name: "Kopí O", sku: null, barcodes: [] },
  { name: "Coca-Cola 320ml", sku: "CC-320", barcodes: ["0036000291452", "12345678"] },
  { name: "白咖啡 White Coffee", sku: null, barcodes: [] },
];
const names = (query: string) => filterProducts(products, query).map((p) => p.name);

describe("filterProducts", () => {
  it("keeps everything for an empty query", () => {
    expect(names("  ")).toHaveLength(4);
  });

  it("matches every word of the name, without case or accents", () => {
    expect(names("milo 1KG")).toEqual(["Milo Tin 1kg"]);
    expect(names("kopi")).toEqual(["Kopí O"]);
    expect(names("咖啡")).toEqual(["白咖啡 White Coffee"]);
  });

  it("matches a SKU in any case", () => {
    expect(names("MIL-")).toEqual(["Milo Tin 1kg"]);
    expect(names("cc-320")).toEqual(["Coca-Cola 320ml"]);
  });

  it("matches part of a barcode, and a UPC-A against its 13-digit form", () => {
    expect(names("955600")).toEqual(["Milo Tin 1kg"]);
    expect(names("036000291452")).toEqual(["Coca-Cola 320ml"]);
    expect(names("1234 5678")).toEqual(["Coca-Cola 320ml"]);
  });
});

describe("hasDuplicateSku", () => {
  it("compares without case", () => {
    const duplicates = new Set(["MIL-1000"]);
    expect(hasDuplicateSku("mil-1000", duplicates)).toBe(true);
    expect(hasDuplicateSku("CC-320", duplicates)).toBe(false);
    expect(hasDuplicateSku(null, duplicates)).toBe(false);
  });
});

describe("scale codes (ADR 0039)", () => {
  const goods = [
    { name: "Bananas", sku: null, barcodes: [], scaleCode: 101 },
    { name: "Prawns", sku: null, barcodes: [], scaleCode: 1010 },
    { name: "Bread", sku: null, barcodes: [] },
  ];
  const found = (query: string) => filterProducts(goods, query).map((p) => p.name);

  it("finds an item by its whole scale code", () => {
    expect(found("101")).toEqual(["Bananas"]);
    expect(found("1010")).toEqual(["Prawns"]);
    expect(found("10")).toEqual([]);
  });

  it("flags a scale code another item has", () => {
    const duplicates = new Set([101]);
    expect(hasDuplicateScaleCode(101, duplicates)).toBe(true);
    expect(hasDuplicateScaleCode(1010, duplicates)).toBe(false);
    expect(hasDuplicateScaleCode(null, duplicates)).toBe(false);
  });
});
