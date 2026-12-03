import { describe, expect, it } from "vitest";
import {
  add,
  amountFromDigits,
  average,
  inclusiveTax,
  measuredAmount,
  measuredQuantityFor,
  multiply,
  negate,
  percentOf,
  roundToIncrement,
  roundUpToIncrement,
  sen,
  stockValue,
  subtract,
  sum,
  ZERO,
} from "./money";

describe("sen", () => {
  it("accepts safe integers", () => {
    expect(sen(1290)).toBe(1290);
    expect(sen(-5)).toBe(-5);
    expect(sen(0)).toBe(ZERO);
  });

  it.each([12.9, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("rejects %s", (value) => {
    expect(() => sen(value)).toThrow(RangeError);
  });
});

describe("arithmetic", () => {
  it("adds, subtracts, negates and sums", () => {
    expect(add(sen(1290), sen(320))).toBe(1610);
    expect(subtract(sen(1610), sen(161))).toBe(1449);
    expect(negate(sen(2))).toBe(-2);
    expect(negate(ZERO)).toBe(0);
    expect(Object.is(negate(ZERO), -0)).toBe(false);
    expect(sum([sen(1), sen(2), sen(3)])).toBe(6);
    expect(sum([])).toBe(0);
  });

  it("multiplies by an integer quantity", () => {
    expect(multiply(sen(320), 3)).toBe(960);
    expect(() => multiply(sen(320), 1.5)).toThrow(RangeError);
  });

  it("refuses results outside the safe integer range", () => {
    const big = sen(Number.MAX_SAFE_INTEGER);
    expect(() => add(big, sen(1))).toThrow(RangeError);
    expect(() => multiply(big, 2)).toThrow(RangeError);
    expect(() => percentOf(big, 600)).toThrow(RangeError);
  });
});

describe("percentOf (half up to the sen)", () => {
  it.each([
    [1610, 1000, 161],
    [1610, 600, 97], // 96.6
    [1449, 1000, 145], // 144.9
    [1449, 600, 87], // 86.94
    [1050, 600, 63],
    [250, 800, 20],
    [25, 1000, 3], // 2.5 rounds up
    [24, 1000, 2], // 2.4 rounds down
    [-25, 1000, -3], // symmetric for negative amounts
    [1234, 0, 0],
  ])("%i × %i bp = %i", (amount, basisPoints, expected) => {
    expect(percentOf(sen(amount), basisPoints)).toBe(expected);
  });

  it.each([-1, 10001, 1.5])("rejects rate %s", (basisPoints) => {
    expect(() => percentOf(sen(100), basisPoints)).toThrow(RangeError);
  });
});

describe("inclusiveTax (gross × rate / (100% + rate), half up)", () => {
  it.each([
    [1060, 600, 60],
    [1000, 600, 57], // 56.60
    [1080, 800, 80],
    [1000, 0, 0],
    [-1060, 600, -60],
  ])("%i at %i bp contains %i tax", (gross, basisPoints, expected) => {
    expect(inclusiveTax(sen(gross), basisPoints)).toBe(expected);
  });
});

describe("roundUpToIncrement", () => {
  it.each([
    [1870, 500, 2000],
    [2000, 500, 2000],
    [1, 100, 100],
    [-150, 100, -100],
  ])("%i up to a multiple of %i → %i", (amount, increment, expected) => {
    expect(roundUpToIncrement(sen(amount), increment)).toBe(expected);
  });

  it.each([0, 1.5])("rejects increment %s", (increment) => {
    expect(() => roundUpToIncrement(sen(100), increment)).toThrow(RangeError);
  });
});

describe("roundToIncrement (nearest, half up)", () => {
  it.each([
    [1868, 5, 1870],
    [1862, 5, 1860],
    [1865, 5, 1865],
    [1250, 100, 1300], // exact half rounds up
    [-1868, 5, -1870],
    [1863, 1, 1863],
  ])("%i to %i → %i", (amount, increment, expected) => {
    expect(roundToIncrement(sen(amount), increment)).toBe(expected);
  });

  it.each([0, -5, 2.5])("rejects increment %s", (increment) => {
    expect(() => roundToIncrement(sen(100), increment)).toThrow(RangeError);
  });
});

describe("average (half up to the sen)", () => {
  it.each([
    [4561, 3, 1520],
    [1001, 2, 501],
    [1000, 3, 333],
    [-1001, 2, -501],
    [0, 5, 0],
  ])("%i over %i → %i", (total, count, expected) => {
    expect(average(sen(total), count)).toBe(expected);
  });

  it("is zero over nothing, and refuses a negative or fractional count", () => {
    expect(average(sen(1290), 0)).toBe(0);
    expect(() => average(sen(1290), 1.5)).toThrow(RangeError);
    expect(() => average(sen(1290), -1)).toThrow(RangeError);
  });
});

describe("measuredAmount (price per unit × thousandths ÷ 1000, half up; ADR 0039)", () => {
  it.each([
    [1290, 346, 446], // 446.34 sen: RM4.46
    [998, 250, 250], // 249.5: an exact half, up
    [1, 500, 1], // 0.5 up
    [1, 499, 0], // 0.499 down
    [2590, 1235, 3199], // 3198.65 up
    [6800, 850, 5780],
    [1290, 1000, 1290],
    [0, 346, 0],
    [1290, 0, 0],
    [10_000_000, 1_000_000, 10_000_000_000],
  ])("%i sen × %i thousandths → %i sen", (price, thousandths, expected) => {
    expect(measuredAmount(sen(price), thousandths)).toBe(expected);
  });

  it("matches a BigInt reference for random prices and weights", () => {
    let state = 20261202;
    const next = (limit: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return state % (limit + 1);
    };
    for (let run = 0; run < 20_000; run++) {
      const price = next(10_000_000);
      const thousandths = 1 + next(999_999);
      const exact = BigInt(price) * BigInt(thousandths);
      const reference = Number(exact / 1000n + (exact % 1000n >= 500n ? 1n : 0n));
      expect(measuredAmount(sen(price), thousandths)).toBe(reference);
    }
  });

  it("is symmetric for a negative price", () => {
    expect(measuredAmount(sen(-998), 250)).toBe(-250);
  });

  it.each([0.5, -1, Number.NaN, 2 ** 53])("refuses %s thousandths", (thousandths) => {
    expect(() => measuredAmount(sen(1290), thousandths)).toThrow(RangeError);
  });

  it("refuses a product that can't be exact", () => {
    expect(() => measuredAmount(sen(2 ** 52), 1_000_000)).toThrow(RangeError);
  });
});

describe("measuredQuantityFor (amount × 1000 ÷ price per unit, half up)", () => {
  it.each([
    [445, 1290, 345], // 344.96
    [446, 1290, 346], // 345.74
    [250, 998, 251], // 250.50: a half, up
    [1290, 1290, 1000],
    [0, 1290, 0],
  ])("%i sen at %i sen per unit → %i thousandths", (amount, price, expected) => {
    expect(measuredQuantityFor(sen(amount), sen(price))).toBe(expected);
  });

  it("refuses a price per unit below one sen", () => {
    expect(() => measuredQuantityFor(sen(445), sen(0))).toThrow(RangeError);
  });
});

describe("amountFromDigits", () => {
  it("reads a number printed with 0 to 2 decimals as sen", () => {
    expect(amountFromDigits(445, 2)).toBe(445);
    expect(amountFromDigits(45, 1)).toBe(450);
    expect(amountFromDigits(4, 0)).toBe(400);
  });

  it.each([
    [1, 3],
    [1, -1],
    [1, 1.5],
    [1.5, 2],
  ])("refuses %s with %s decimals", (value, decimals) => {
    expect(() => amountFromDigits(value, decimals)).toThrow(RangeError);
  });
});

describe("stockValue (ADR 0040: latest cost, half up)", () => {
  it("is cost × on hand ÷ 1000", () => {
    expect(stockValue(sen(250), 12_000)).toBe(3000);
    // 0.346 kg at RM 12.90 a kg: 446.34 sen → 446
    expect(stockValue(sen(1290), 346)).toBe(446);
    // 0.5 sen rounds up
    expect(stockValue(sen(1), 500)).toBe(1);
    expect(stockValue(sen(1), 499)).toBe(0);
  });

  it("is zero for nothing or negative stock", () => {
    expect(stockValue(sen(250), 0)).toBe(0);
    expect(stockValue(sen(250), -3000)).toBe(0);
  });

  it("stays exact for large amounts and refuses fractions", () => {
    // The product passes 2^53; the value does not.
    expect(stockValue(sen(9_000_000), 1_000_000_000_000)).toBe(9_000_000_000_000_000);
    expect(() => stockValue(sen(1), 1.5)).toThrow(RangeError);
    expect(stockValue(sen(-100), 1500)).toBe(-150);
  });
});
