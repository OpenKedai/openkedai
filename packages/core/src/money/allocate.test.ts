import { describe, expect, it } from "vitest";
import { allocate, apportion } from "./allocate";
import { type Money, sen, sum } from "./money";

const amounts = (values: number[]): Money[] => values.map(sen);

describe("allocate", () => {
  it("splits pro rata (V6: 10% of 12.90 + 3.20)", () => {
    expect(allocate(sen(161), amounts([1290, 320]))).toEqual([129, 32]);
  });

  it("gives the remainder to the largest part", () => {
    // 100 × 1/3 = 33.33 each; floors sum to 99, the extra sen goes to the largest.
    expect(allocate(sen(100), amounts([300, 301, 300]))).toEqual([33, 34, 33]);
  });

  it("breaks ties for the largest part by position", () => {
    expect(allocate(sen(100), amounts([300, 300, 300]))).toEqual([34, 33, 33]);
  });

  it("never gives a part more than its own amount", () => {
    // Floors are all 0; the remainder 2 cannot all go to a 1-sen part.
    expect(allocate(sen(2), amounts([1, 1, 1]))).toEqual([1, 1, 0]);
  });

  it("handles zero amounts and parts", () => {
    expect(allocate(sen(0), amounts([500, 300]))).toEqual([0, 0]);
    expect(allocate(sen(0), amounts([0, 0]))).toEqual([0, 0]);
    expect(allocate(sen(0), [])).toEqual([]);
    expect(allocate(sen(50), amounts([0, 100]))).toEqual([0, 50]);
  });

  it("rejects amounts it cannot allocate", () => {
    expect(() => allocate(sen(-1), amounts([100]))).toThrow(RangeError);
    expect(() => allocate(sen(101), amounts([100]))).toThrow(RangeError);
    expect(() => allocate(sen(1), amounts([100, -100, 1]))).toThrow(RangeError);
    const huge = sen(Number.MAX_SAFE_INTEGER);
    expect(() => allocate(huge, [huge])).toThrow(/out of range/);
  });

  it("always sums exactly and stays within each part (property test)", () => {
    const random = mulberry32(20261027);
    const int = (max: number) => Math.floor(random() * (max + 1));
    for (let run = 0; run < 5000; run++) {
      const parts = Array.from({ length: 1 + int(12) }, () =>
        sen(random() < 0.2 ? int(5) : int(500_000)),
      );
      const total = sum(parts);
      const amount = sen(random() < 0.1 ? total : int(total));
      const shares = allocate(amount, parts);

      expect(sum(shares)).toBe(amount);
      shares.forEach((share, i) => {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(parts[i] as number);
      });
    }
  });
});

/** Small seeded PRNG so the property test is reproducible without a dependency. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("apportion (largest remainder)", () => {
  it("splits in proportion to whole-number weights", () => {
    expect(apportion(sen(1500), [1, 2])).toEqual([500, 1000]);
    expect(apportion(sen(1868), [1, 1, 1])).toEqual([623, 623, 622]);
  });

  it("gives leftover sen to the largest fractions, earlier parts first on a tie", () => {
    // 100 / 3 = 33.33 each: one sen left, to the first.
    expect(apportion(sen(100), [1, 1, 1])).toEqual([34, 33, 33]);
    // 10 × 1/6 = 1.67, 10 × 2/6 = 3.33, 10 × 3/6 = 5: the first fraction is larger.
    expect(apportion(sen(10), [1, 2, 3])).toEqual([2, 3, 5]);
  });

  it("can split more sen than the weights add up to", () => {
    expect(apportion(sen(1000), [1, 1])).toEqual([500, 500]);
  });

  it("handles zero amounts and zero weights", () => {
    expect(apportion(sen(0), [1, 2])).toEqual([0, 0]);
    expect(apportion(sen(0), [0, 0])).toEqual([0, 0]);
    expect(apportion(sen(7), [0, 3])).toEqual([0, 7]);
    expect(apportion(sen(0), [])).toEqual([]);
  });

  it("rejects what it cannot split", () => {
    expect(() => apportion(sen(-1), [1])).toThrow(RangeError);
    expect(() => apportion(sen(1), [0, 0])).toThrow(RangeError);
    expect(() => apportion(sen(1), [1, -1])).toThrow(RangeError);
    expect(() => apportion(sen(1), [1.5])).toThrow(RangeError);
  });

  it("stays exact for large amounts and weights", () => {
    const big = sen(Number.MAX_SAFE_INTEGER);
    const shares = apportion(big, [Number.MAX_SAFE_INTEGER, 1]);
    expect(sum(shares)).toBe(big);
  });

  it("always sums exactly, with each share within a sen of its exact value (property test)", () => {
    const random = mulberry32(20261028);
    const int = (max: number) => Math.floor(random() * (max + 1));
    for (let run = 0; run < 5000; run++) {
      const weights = Array.from({ length: 1 + int(8) }, () => int(random() < 0.2 ? 3 : 50_000));
      if (!weights.some((weight) => weight > 0)) weights[0] = 1;
      const amount = sen(int(1_000_000));
      const shares = apportion(amount, weights);
      const total = weights.reduce((acc, weight) => acc + weight, 0);

      expect(sum(shares)).toBe(amount);
      shares.forEach((share, i) => {
        const exact = (amount * (weights[i] as number)) / total;
        expect(share).toBeGreaterThanOrEqual(Math.floor(exact));
        expect(share).toBeLessThanOrEqual(Math.ceil(exact));
      });
    }
  });
});
