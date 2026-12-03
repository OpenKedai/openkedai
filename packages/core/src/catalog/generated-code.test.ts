import { describe, expect, it } from "vitest";
import { isScaleCode, normalizeCode } from "./barcode";
import {
  deviceSegment,
  GENERATED_PREFIX,
  generatedCode,
  HUB_SEGMENT,
  nextGeneratedCode,
  readGeneratedCode,
} from "./generated-code";

describe("shop-made barcodes (ADR 0042)", () => {
  it("makes EAN-13s in 040–049 with the segment and count", () => {
    expect(GENERATED_PREFIX).toBe("04");
    expect(generatedCode(HUB_SEGMENT, 1)).toBe("0400000000015"); // the sample goods' first
    expect(generatedCode(1, 1)).toBe("0400100000014");
    expect(generatedCode(999, 9_999_999)).toMatch(/^04999999999\d{2}$/);
    for (const [segment, count] of [
      [-1, 1],
      [1000, 1],
      [1.5, 1],
      [1, 0],
      [1, 10_000_000],
    ] as const) {
      expect(() => generatedCode(segment, count)).toThrow(RangeError);
    }
  });

  it("reads a device's segment from its code", () => {
    expect(deviceSegment("T2")).toBe(2);
    expect(deviceSegment("T999")).toBe(999);
    for (const code of ["T0", "T1000", "T02", "D1", "t2", "", "KL1-T2"]) {
      expect(deviceSegment(code)).toBeNull();
    }
  });

  it("reads its own codes back, and nothing else", () => {
    expect(readGeneratedCode("0400100000014")).toEqual({ segment: 1, count: 1 });
    expect(readGeneratedCode("0400100000015")).toBeNull(); // check digit
    expect(readGeneratedCode("4006381333931")).toBeNull();
    expect(readGeneratedCode("040010000001")).toBeNull();
  });

  it("goes one past the segment's highest code, whatever else is there", () => {
    const existing = [
      generatedCode(2, 7),
      generatedCode(2, 3),
      generatedCode(3, 50),
      "4006381333931",
      "ABC-12",
    ];
    expect(nextGeneratedCode(2, existing)).toBe(generatedCode(2, 8));
    expect(nextGeneratedCode(3, existing)).toBe(generatedCode(3, 51));
    expect(nextGeneratedCode(4, existing)).toBe(generatedCode(4, 1));
    expect(nextGeneratedCode(4, new Set<string>())).toBe(generatedCode(4, 1));
    expect(() => nextGeneratedCode(2, [generatedCode(2, 9_999_999)])).toThrow(RangeError);
  });

  it("never makes a scale code, a code normalising changes, or another segment's code (property test)", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    for (let i = 0; i < 2000; i++) {
      const segment = Math.floor(random() * 1000);
      const count = 1 + Math.floor(random() * 9_999_999);
      const code = generatedCode(segment, count);
      expect(isScaleCode(code)).toBe(false);
      expect(normalizeCode(code)).toEqual({ ok: true, code });
      expect(readGeneratedCode(code)).toEqual({ segment, count });
      const other = (segment + 1 + Math.floor(random() * 998)) % 1000;
      expect(nextGeneratedCode(other, [code])).toBe(generatedCode(other, 1));
    }
  });
});
