import { describe, expect, it } from "vitest";
import { lineText, priceText, quantityText, readScaleCode, readTare, tareInput } from "./measure";
import {
  exampleValue,
  layoutParts,
  nextRule,
  readSample,
  type ScaleRule,
  withEmbedded,
} from "./scale";

const MYR = { code: "MYR", symbol: "RM", minorUnits: 2 };

// The country pack's scale label vectors (packages/country-my/fixtures/vectors.json).
const rules: ScaleRule[] = [
  { prefix: "21", embedded: "price", layout: "PPIIIIIVVVVVC", decimals: 2 },
  { prefix: "22", embedded: "weight", layout: "PPIIIIIVVVVVC", decimals: 3 },
  { prefix: "23", embedded: "price", layout: "PPIIIIXVVVVVC", decimals: 2 },
];
const prawns = { name: "Prawns", price: 1290, unit: "kg" as const, scaleCode: 1234 };
const bread = { name: "Bread", price: 650, unit: null, scaleCode: 12 };

describe("measures on the back office's pages", () => {
  it("shows prices per unit and quantities with their unit", () => {
    expect(priceText({ price: 1290, unit: "kg" }, MYR)).toBe("RM12.90/kg");
    expect(priceText({ price: 650, unit: null }, MYR)).toBe("RM6.50");
    expect(quantityText(346, "kg")).toBe("0.346 kg");
    expect(quantityText(2)).toBe("2");
    expect(lineText({ quantity: 850, unit: "kg", name: "Ikan siakap" })).toBe(
      "0.850 kg Ikan siakap",
    );
    expect(lineText({ quantity: 2, name: "Teh tarik" })).toBe("2 × Teh tarik");
  });

  it("reads a tare in the unit and a scale code", () => {
    expect(readTare("0.015")).toBe(15);
    expect(readTare("0,015")).toBe(15);
    expect(readTare("")).toBe(0);
    expect(readTare("0")).toBe(0);
    expect(readTare("15g")).toBeNull();
    expect(readTare("0.0155")).toBeNull();
    expect(tareInput(15)).toBe("0.015");
    expect(tareInput(0)).toBe("");
    expect(readScaleCode(" 101 ")).toBe(101);
    expect(readScaleCode("")).toBeNull();
    expect(readScaleCode("0")).toBeUndefined();
    expect(readScaleCode("1000000")).toBeUndefined();
    expect(readScaleCode("1a")).toBeUndefined();
  });
});

describe("scale label rules", () => {
  it("describes a layout", () => {
    expect(layoutParts("PPIIIIIVVVVVC")).toEqual({ item: 5, check: false, value: 5 });
    expect(layoutParts("PPIIIIXVVVVVC")).toEqual({ item: 4, check: true, value: 5 });
    expect(layoutParts("PPIIIIIIVVVVC")).toEqual({ item: 6, check: false, value: 4 });
  });

  it("adds a rule for the first free start, and keeps decimals possible", () => {
    expect(nextRule(rules)).toEqual({
      prefix: "20",
      embedded: "weight",
      layout: "PPIIIIIVVVVVC",
      decimals: 3,
    });
    const all = ["20", "21", "22", "23", "24", "25", "26", "27", "28", "29"].map((prefix) => ({
      ...rules[0],
      prefix,
    })) as ScaleRule[];
    expect(nextRule(all)).toBeUndefined();
    expect(withEmbedded(rules[1] as ScaleRule, "price").decimals).toBe(2);
    expect(withEmbedded(rules[0] as ScaleRule, "price").decimals).toBe(2);
  });

  it("shows how a value of 12345 reads with the decimals chosen", () => {
    expect(exampleValue({ embedded: "price", decimals: 2 })).toEqual({ price: 12345 });
    expect(exampleValue({ embedded: "price", decimals: 0 })).toEqual({ price: 1234500 });
    expect(exampleValue({ embedded: "weight", decimals: 3 })).toEqual({ quantity: 12345 });
    expect(exampleValue({ embedded: "weight", decimals: 2 })).toEqual({ quantity: 123450 });
  });
});

describe("trying a barcode", () => {
  const products = [prawns, bread];

  it("reads weight labels with the item's price per unit", () => {
    expect(readSample("2201234003463", rules, products)).toEqual({
      kind: "weight",
      itemCode: 1234,
      product: prawns,
      quantity: 346,
      unit: "kg",
      amount: 446,
    });
  });

  it("reads price labels, with a weight estimated for an item sold by weight", () => {
    expect(readSample("2101234004456", rules, products)).toEqual({
      kind: "price",
      itemCode: 1234,
      product: prawns,
      price: 445,
      estimate: 345,
    });
    expect(readSample("2300123456783", rules, products)).toEqual({
      kind: "price",
      itemCode: 12,
      product: bread,
      price: 45678,
    });
  });

  it("says when no item has the code, or a weight is for an item sold by the piece", () => {
    expect(readSample("2201234003463", rules, [bread])).toEqual({
      kind: "unknown",
      itemCode: 1234,
      quantity: 346,
    });
    expect(readSample("2201234003463", rules, [{ ...bread, scaleCode: 1234 }])).toMatchObject({
      kind: "mismatch",
      quantity: 346,
    });
  });

  it("leaves other codes to the product lookup", () => {
    expect(readSample("", rules, products)).toEqual({ kind: "empty" });
    expect(readSample("2012345123458", rules, products)).toEqual({ kind: "noRule", prefix: "20" });
    expect(readSample("0401234567893", rules, products)).toEqual({ kind: "notLabel" });
    expect(readSample("9556001234568", rules, products)).toEqual({ kind: "notLabel" });
    expect(readSample("ABC-1", rules, products)).toEqual({ kind: "notLabel" });
    expect(readSample("2201234003464", rules, products)).toEqual({ kind: "checkDigit" });
    // A label whose value is zero is never read.
    expect(readSample("2201234000004", rules, products)).toEqual({ kind: "noValue" });
  });
});
