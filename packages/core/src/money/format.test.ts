import { describe, expect, it } from "vitest";
import { formatDecimal, formatMoney, formatUnitPrice } from "./format";
import { sen } from "./money";

const MYR = { symbol: "RM", minorUnits: 2 };

describe("formatMoney", () => {
  it.each([
    [1290, "RM12.90"],
    [5, "RM0.05"],
    [0, "RM0.00"],
    [-129, "-RM1.29"],
    [123456789, "RM1,234,567.89"],
  ])("%i → %s", (amount, expected) => {
    expect(formatMoney(sen(amount), MYR)).toBe(expected);
  });

  it("supports currencies without minor units", () => {
    expect(formatMoney(sen(1500), { symbol: "¥", minorUnits: 0 })).toBe("¥1,500");
  });
});

describe("formatDecimal", () => {
  it.each([
    [1290, "12.90"],
    [5, "0.05"],
    [0, "0.00"],
    [-129, "-1.29"],
    [123456789, "1234567.89"],
  ])("%i → %s, for spreadsheets", (amount, expected) => {
    expect(formatDecimal(sen(amount), 2)).toBe(expected);
  });

  it("supports currencies without minor units", () => {
    expect(formatDecimal(sen(1500), 0)).toBe("1500");
  });
});

describe("formatUnitPrice", () => {
  it("names the price per unit by the unit's symbol", () => {
    expect(formatUnitPrice(sen(1290), "kg", MYR)).toBe("RM12.90/kg");
    expect(formatUnitPrice(sen(800), "m", MYR)).toBe("RM8.00/m");
    expect(formatUnitPrice(sen(123456), "l", MYR)).toBe("RM1,234.56/l");
  });
});
