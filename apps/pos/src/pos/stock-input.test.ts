import { describe, expect, it } from "vitest";
import { readStockInput, stockInputText } from "./stock-input";

describe("stock typed at the till (ADR 0040)", () => {
  it("reads pieces and measured quantities into thousandths", () => {
    expect(readStockInput("24", null, "positive")).toBe(24_000);
    expect(readStockInput(" 12.345 ", "kg", "positive")).toBe(12_345);
    expect(readStockInput("0,5", "kg", "positive")).toBe(500);
    expect(readStockInput("0", null, "zeroOrMore")).toBe(0);
  });

  it("refuses empty, signed, zero where it must be above and too many decimals", () => {
    expect(readStockInput("", null, "zeroOrMore")).toBeNull();
    expect(readStockInput("-2", null, "zeroOrMore")).toBeNull();
    expect(readStockInput("−2", null, "positive")).toBeNull();
    expect(readStockInput("0", null, "positive")).toBeNull();
    expect(readStockInput("1.2345", "kg", "positive")).toBeNull();
    expect(readStockInput("abc", null, "positive")).toBeNull();
  });

  it("writes a field's text the way it reads back", () => {
    expect(stockInputText(24_000)).toBe("24");
    expect(stockInputText(1_500)).toBe("1.500");
    expect(stockInputText(-2_000)).toBe("-2");
    expect(readStockInput(stockInputText(12_345), "kg", "positive")).toBe(12_345);
  });
});
