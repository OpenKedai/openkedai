import { describe, expect, it } from "vitest";
import {
  formatMeasure,
  formatQuantity,
  isMeasureUnit,
  MAX_MEASURED_QUANTITY,
  MEASURE_SCALE,
  MEASURE_UNITS,
  netQuantity,
  parseQuantity,
  splitUnitsOf,
} from "./units";

describe("measure units", () => {
  it("are kg, l and m, all in thousandths", () => {
    expect(MEASURE_UNITS).toEqual(["kg", "l", "m"]);
    expect(MEASURE_SCALE).toBe(1000);
    expect(MAX_MEASURED_QUANTITY).toBe(1_000_000);
  });

  it("isMeasureUnit knows only the three", () => {
    for (const unit of MEASURE_UNITS) expect(isMeasureUnit(unit)).toBe(true);
    for (const value of ["g", "KG", "", null, undefined, 1, "each", "piece"]) {
      expect(isMeasureUnit(value)).toBe(false);
    }
  });
});

describe("parseQuantity", () => {
  it.each([
    ["0.346", 346],
    ["1,5", 1500],
    ["2", 2000],
    [" 0.25 ", 250],
    ["0.001", 1],
    [".5", 500],
    ["0,5", 500],
    ["1.", 1000],
    ["12.30", 12_300],
    ["0001.200", 1200],
    ["1000", 1_000_000],
    ["1000.000", 1_000_000],
  ])("reads %j as %i thousandths", (text, expected) => {
    expect(parseQuantity(text)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    ".",
    ",",
    "0",
    "0.000",
    "0.0005",
    "1.2345",
    "1.2.3",
    "1,2,3",
    "1,000.5",
    "1.000,5",
    "1 000",
    "-1",
    "+1",
    "1e3",
    "0x10",
    "1000.001",
    "1001",
    "12345678",
    "99999999999999999999999",
    "１.５",
    "abc",
    "1kg",
    "Infinity",
    "NaN",
  ])("refuses %j", (text) => {
    expect(parseQuantity(text)).toBeNull();
  });

  it("never reads a comma as a thousands separator", () => {
    // "1,000" is one and nothing more: the comma is the decimal point (ADR 0039).
    expect(parseQuantity("1,000")).toBe(1000);
  });
});

describe("formatMeasure and formatQuantity", () => {
  it("always writes three decimals with a point", () => {
    expect(formatMeasure(346)).toBe("0.346");
    expect(formatMeasure(1500)).toBe("1.500");
    expect(formatMeasure(1)).toBe("0.001");
    expect(formatMeasure(1_000_000)).toBe("1000.000");
  });

  it("names the unit by its symbol, or writes pieces as a whole number", () => {
    expect(formatQuantity(346, "kg")).toBe("0.346 kg");
    expect(formatQuantity(1250, "l")).toBe("1.250 l");
    expect(formatQuantity(2000, "m")).toBe("2.000 m");
    expect(formatQuantity(2)).toBe("2");
    expect(formatQuantity(2, null)).toBe("2");
  });

  it("round-trips every quantity from 1 to 1,000,000 through parseQuantity", () => {
    for (let quantity = 1; quantity <= MAX_MEASURED_QUANTITY; quantity++) {
      if (parseQuantity(formatMeasure(quantity)) !== quantity) {
        throw new Error(`${quantity} doesn't round-trip (${formatMeasure(quantity)})`);
      }
    }
  });

  it("refuses what isn't a whole number of thousandths", () => {
    expect(() => formatMeasure(0.5)).toThrow(RangeError);
    expect(() => formatMeasure(-1)).toThrow(RangeError);
  });
});

describe("netQuantity", () => {
  it("takes the tare off the gross reading", () => {
    expect(netQuantity(1000, 15)).toBe(985);
    expect(netQuantity(346, 0)).toBe(346);
  });

  it("is null when nothing is left", () => {
    expect(netQuantity(15, 15)).toBeNull();
    expect(netQuantity(10, 15)).toBeNull();
  });
});

describe("splitUnitsOf", () => {
  it("counts a measured line as one unit and pieces as their quantity", () => {
    expect(splitUnitsOf({ quantity: 850, unit: "kg" })).toBe(1);
    expect(splitUnitsOf({ quantity: 3 })).toBe(3);
    expect(splitUnitsOf({ quantity: 3, unit: undefined })).toBe(3);
  });
});
