import { describe, expect, it } from "vitest";
import { MAX_ENTERED_PRICE, readEnteredPrice } from "./price-entry";

describe("a price typed at the till", () => {
  it("reads ringgit and sen", () => {
    expect(readEnteredPrice("3.45", 2)).toEqual({ kind: "ok", amount: 345 });
    expect(readEnteredPrice(" 12 ", 2)).toEqual({ kind: "ok", amount: 1200 });
    expect(readEnteredPrice(".5", 2)).toEqual({ kind: "ok", amount: 50 });
    expect(readEnteredPrice("1,299.90", 2)).toEqual({ kind: "ok", amount: 129_990 });
  });

  it("says nothing about an empty field", () => {
    expect(readEnteredPrice("", 2)).toEqual({ kind: "empty" });
    expect(readEnteredPrice("   ", 2)).toEqual({ kind: "empty" });
  });

  it("refuses zero, negatives, letters and more than two decimals", () => {
    for (const text of ["0", "0.00", "-3", "abc", "3.456", "RM3", "3..4"]) {
      expect(readEnteredPrice(text, 2), text).toEqual({ kind: "invalid" });
    }
  });

  it("refuses a comma used as the decimal point, which would read as a hundred times more", () => {
    // parseMoney takes a comma only as a thousands separator: "3,45" is never RM345.00.
    for (const text of ["3,45", "3,4", "12,90", "1,2345", "1.299,90", "0,500", "1234,567"]) {
      expect(readEnteredPrice(text, 2), text).toEqual({ kind: "invalid" });
    }
  });

  it("refuses more than the largest price a till may take", () => {
    expect(readEnteredPrice("100000", 2)).toEqual({ kind: "ok", amount: MAX_ENTERED_PRICE });
    expect(readEnteredPrice("100000.01", 2)).toEqual({ kind: "tooHigh" });
    expect(readEnteredPrice("99999999999999999999", 2)).toEqual({ kind: "tooHigh" });
  });
});
