import { describe, expect, it } from "vitest";
import {
  CODE_MAX_LENGTH,
  gs1CheckDigit,
  isScaleCode,
  normalizeCode,
  normalizeSku,
  SKU_MAX_LENGTH,
  skuKey,
} from "./barcode";

/** Appends the GS1 check digit to a code without one. */
const withCheck = (digits: string) => `${digits}${gs1CheckDigit(digits)}`;

describe("gs1CheckDigit", () => {
  it("computes the check digit of known codes", () => {
    // Published examples: an EAN-13, an EAN-8, a UPC-A and a GTIN-14.
    expect(gs1CheckDigit("400638133393")).toBe(1);
    expect(gs1CheckDigit("9638507")).toBe(4);
    expect(gs1CheckDigit("03600029145")).toBe(2);
    expect(gs1CheckDigit("1001234567890")).toBe(2);
    expect(gs1CheckDigit("000000000000")).toBe(0);
  });
});

describe("normalizeCode", () => {
  it("refuses a receipt's code in either case (ADR 0042), but not text that only looks close", () => {
    expect(normalizeCode("R100226120200042020")).toEqual({ ok: false, reason: "reserved" });
    expect(normalizeCode("r1002 26120200042020")).toEqual({ ok: false, reason: "reserved" });
    // A wrong check digit isn't a receipt's code: an ordinary Code 128 text.
    expect(normalizeCode("R100226120200042021")).toEqual({ ok: true, code: "R100226120200042021" });
  });

  it("keeps a valid EAN-13 and EAN-8", () => {
    expect(normalizeCode("4006381333931")).toEqual({ ok: true, code: "4006381333931" });
    expect(normalizeCode("96385074")).toEqual({ ok: true, code: "96385074" });
  });

  it("turns a UPC-A into the EAN-13 with a leading zero", () => {
    expect(normalizeCode("036000291452")).toEqual({ ok: true, code: "0036000291452" });
    // iOS reports the same label as EAN-13 already: both end up equal.
    expect(normalizeCode("0036000291452")).toEqual({ ok: true, code: "0036000291452" });
  });

  it("drops the leading zero of a GTIN-14 and keeps other GTIN-14s", () => {
    expect(normalizeCode("04006381333931")).toEqual({ ok: true, code: "4006381333931" });
    expect(normalizeCode("10012345678902")).toEqual({ ok: true, code: "10012345678902" });
  });

  it("finds an EAN-8 however long the scanner made it, zero-padded to 12, 13 or 14 digits", () => {
    // GS1 writes a GTIN-8 in a longer field with leading zeros; the check digit stays the same.
    for (const padded of ["000096385074", "0000096385074", "00000096385074"]) {
      expect(normalizeCode(padded)).toEqual({ ok: true, code: "96385074" });
    }
    // A UPC-A whose company prefix starts 0000 is not an EAN-8.
    expect(normalizeCode("0000123456784")).toEqual({ ok: true, code: "0000123456784" });
  });

  it("refuses a numeric code of GS1 length with a wrong check digit", () => {
    expect(normalizeCode("4006381333932")).toEqual({ ok: false, reason: "checkDigit" });
    expect(normalizeCode("96385075")).toEqual({ ok: false, reason: "checkDigit" });
    expect(normalizeCode("036000291453")).toEqual({ ok: false, reason: "checkDigit" });
    expect(normalizeCode("10012345678903")).toEqual({ ok: false, reason: "checkDigit" });
  });

  it("drops spaces and control characters", () => {
    expect(normalizeCode(" 400 6381 333931\r\n")).toEqual({ ok: true, code: "4006381333931" });
    expect(normalizeCode("AB\t-12\u0000")).toEqual({ ok: true, code: "AB-12" });
  });

  it("keeps other codes as typed", () => {
    expect(normalizeCode("12345")).toEqual({ ok: true, code: "12345" });
    expect(normalizeCode("123456789")).toEqual({ ok: true, code: "123456789" });
    expect(normalizeCode("abc-123/X")).toEqual({ ok: true, code: "abc-123/X" });
    expect(normalizeCode("x".repeat(CODE_MAX_LENGTH)).ok).toBe(true);
  });

  it("refuses empty, too long and non-ASCII codes", () => {
    expect(normalizeCode("")).toEqual({ ok: false, reason: "empty" });
    expect(normalizeCode(" \n ")).toEqual({ ok: false, reason: "empty" });
    expect(normalizeCode("x".repeat(CODE_MAX_LENGTH + 1))).toEqual({
      ok: false,
      reason: "tooLong",
    });
    expect(normalizeCode("kopi-ö")).toEqual({ ok: false, reason: "characters" });
    expect(normalizeCode("咖啡")).toEqual({ ok: false, reason: "characters" });
  });

  it("finds codes from the company-internal range with computed check digits", () => {
    const code = withCheck("040123400001");
    expect(normalizeCode(code)).toEqual({ ok: true, code });
  });
});

describe("isScaleCode", () => {
  it("tells EAN-13 codes starting with 2 from others", () => {
    expect(isScaleCode(withCheck("201234500150"))).toBe(true);
    expect(isScaleCode(withCheck("291234500150"))).toBe(true);
    expect(isScaleCode("4006381333931")).toBe(false);
    expect(isScaleCode("2012345")).toBe(false);
    expect(isScaleCode("2A12345001501")).toBe(false);
  });
});

describe("normalizeSku", () => {
  it("trims and turns empty into null", () => {
    expect(normalizeSku("  KOPI-01 ")).toBe("KOPI-01");
    expect(normalizeSku("   ")).toBeNull();
    expect(normalizeSku("")).toBeNull();
  });

  it("refuses a SKU longer than the limit", () => {
    expect(normalizeSku("x".repeat(SKU_MAX_LENGTH))).toBe("x".repeat(SKU_MAX_LENGTH));
    expect(() => normalizeSku("x".repeat(SKU_MAX_LENGTH + 1))).toThrow(RangeError);
  });

  it("compares without case", () => {
    expect(skuKey("kopi-01")).toBe(skuKey("KOPI-01"));
  });
});
