import { describe, expect, it } from "vitest";
import {
  formatStock,
  isStockReason,
  MAX_STOCK_LINES,
  MAX_STOCK_QUANTITY,
  parseStockQuantity,
  STOCK_REASONS,
  STOCK_SCALE,
} from "./quantity";

describe("stock constants", () => {
  it("count thousandths, with eight reasons", () => {
    expect(STOCK_SCALE).toBe(1000);
    expect(MAX_STOCK_LINES).toBe(500);
    expect(MAX_STOCK_QUANTITY).toBe(1e12);
    expect(STOCK_REASONS).toEqual([
      "damaged",
      "expired",
      "lost",
      "stolen",
      "found",
      "used",
      "correction",
      "other",
    ]);
    expect(isStockReason("damaged")).toBe(true);
    expect(isStockReason("melted")).toBe(false);
    expect(isStockReason(3)).toBe(false);
  });
});

describe("parseStockQuantity", () => {
  it.each([
    ["12", null, 12_000],
    ["0", null, 0],
    ["-0", null, 0],
    ["1.5", null, 1500],
    ["1,5", "kg", 1500],
    ["0.346", "kg", 346],
    [" 2 ", "l", 2000],
    ["-2", null, -2000],
    ["−0.250", "kg", -250],
    [".5", null, 500],
    ["1000000000", null, MAX_STOCK_QUANTITY],
  ] as const)("reads %j (%s) as %i", (text, unit, expected) => {
    expect(parseStockQuantity(text, unit)).toBe(expected);
  });

  it.each(["", " ", "-", ".", "1.2345", "1,000.5", "1 000", "+3", "abc", "1000000000.001", "--1"])(
    "refuses %j",
    (text) => {
      expect(parseStockQuantity(text, null)).toBeNull();
    },
  );
});

describe("formatStock", () => {
  it.each([
    [12_000, null, "12"],
    [-2000, null, "−2"],
    [1500, null, "1.500"],
    [0, null, "0"],
    [346, "kg", "0.346 kg"],
    [-250, "l", "−0.250 l"],
  ] as const)("shows %i (%s) as %j", (value, unit, expected) => {
    expect(formatStock(value, unit)).toBe(expected);
  });

  it("reads back what it shows", () => {
    for (const value of [12_000, 1500, 0, 346, 999_999]) {
      expect(parseStockQuantity(formatStock(value, null), null)).toBe(value);
    }
    expect(parseStockQuantity(formatStock(-2000, null), null)).toBe(-2000);
  });

  it("refuses fractions of a thousandth", () => {
    expect(() => formatStock(1.5, null)).toThrow(RangeError);
  });
});
