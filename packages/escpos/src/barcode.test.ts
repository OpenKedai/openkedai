import { describe, expect, it } from "vitest";
import {
  barcodeBitmap,
  barcodeModules,
  CODE128_PATTERNS,
  code128Symbols,
  moduleDotsFor,
  type Symbology,
  symbologyFor,
} from "./barcode";
import { EscPos } from "./builder";
import { describe as describeBytes } from "./describe";

const bits = (modules: boolean[]) => modules.map((dark) => (dark ? "1" : "0")).join("");

describe("EAN-13 and EAN-8", () => {
  it("encodes GS1's EAN-13 example 4006381333931 (first digit 4: L G L L G G)", () => {
    const left = ["0001101", "0100111", "0101111", "0111101", "0001001", "0110011"];
    const right = ["1000010", "1000010", "1000010", "1110100", "1000010", "1100110"];
    const expected = `101${left.join("")}01010${right.join("")}101`;
    expect(bits(barcodeModules("ean13", "4006381333931"))).toBe(expected);
    expect(expected).toHaveLength(95);
  });

  it("encodes GS1's EAN-8 example 96385074", () => {
    const left = ["0001011", "0101111", "0111101", "0110111"];
    const right = ["1001110", "1110010", "1000100", "1011100"];
    expect(bits(barcodeModules("ean8", "96385074"))).toBe(
      `101${left.join("")}01010${right.join("")}101`,
    );
  });

  it("refuses a wrong check digit or the wrong length", () => {
    expect(() => barcodeModules("ean13", "4006381333932")).toThrow(RangeError);
    expect(() => barcodeModules("ean8", "96385075")).toThrow(RangeError);
    expect(() => barcodeModules("ean13", "400638133393")).toThrow(RangeError);
    expect(() => barcodeModules("ean8", "9638507A")).toThrow(RangeError);
  });
});

describe("Code 128", () => {
  it("has 107 distinct patterns of 11 modules, and a stop of 13", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    for (const [index, pattern] of CODE128_PATTERNS.entries()) {
      const sum = [...pattern].reduce((total, width) => total + Number(width), 0);
      expect(sum).toBe(index === 106 ? 13 : 11);
    }
  });

  it("codes a receipt code as start B, R, code C and nine pairs, with check 32", () => {
    const code = "R100226120200042020";
    expect(code128Symbols(code)).toEqual([104, 50, 99, 10, 2, 26, 12, 2, 0, 4, 20, 20, 32, 106]);
    const modules = barcodeModules("code128", code);
    expect(modules).toHaveLength(156);
    // Every symbol starts with a bar and ends with a space; the stop ends with a bar.
    expect(modules[0]).toBe(true);
    expect(modules.at(-1)).toBe(true);
  });

  it("keeps short digit runs in set B and starts in C for a long run", () => {
    // "AB12C": no run of four.
    expect(code128Symbols("AB12C").slice(0, 6)).toEqual([104, 33, 34, 17, 18, 35]);
    // Six digits: start C, three pairs.
    expect(code128Symbols("123456").slice(0, 4)).toEqual([105, 12, 34, 56]);
    // Five digits: the first in B, then C.
    expect(code128Symbols("12345").slice(0, 5)).toEqual([104, 17, 99, 23, 45]);
    // Digits then letters: back to B.
    expect(code128Symbols("1234X").slice(0, 5)).toEqual([105, 12, 34, 100, 56]);
  });

  it("refuses what set B can't carry", () => {
    expect(() => barcodeModules("code128", "")).toThrow(RangeError);
    expect(() => barcodeModules("code128", "café")).toThrow(RangeError);
  });
});

describe("choosing and sizing", () => {
  it("picks the symbology a stored code prints as", () => {
    expect(symbologyFor("4006381333931")).toBe("ean13");
    expect(symbologyFor("96385074")).toBe("ean8");
    expect(symbologyFor("ABC-12")).toBe("code128");
    // A 13-digit code with a wrong check digit still prints, as Code 128.
    expect(symbologyFor("4006381333932")).toBe("code128");
    expect(symbologyFor("x".repeat(60))).toBeNull();
    expect(symbologyFor("")).toBeNull();
    expect(symbologyFor("tab\there")).toBeNull();
  });

  it("uses 3 dots a module where it fits, else 2, else nothing", () => {
    const code = "R100226120200042020";
    expect(moduleDotsFor("code128", code, 384)).toBe(2);
    expect(moduleDotsFor("code128", code, 576)).toBe(3);
    expect(moduleDotsFor("code128", code, 300)).toBeNull();
    expect(moduleDotsFor("ean13", "4006381333931", 384)).toBe(3);
  });

  it("draws the bars centred, whole dots wide, every row the same", () => {
    const bitmap = barcodeBitmap("ean8", "96385074", 384, 2, 10);
    expect(bitmap.width).toBe(384);
    expect(bitmap.height).toBe(10);
    const row = (y: number) => {
      const out: boolean[] = [];
      for (let x = 0; x < bitmap.width; x++) {
        out.push(((bitmap.data[y * 48 + (x >> 3)] ?? 0) & (0x80 >> (x & 7))) !== 0);
      }
      return out;
    };
    const first = row(0);
    expect(row(9)).toEqual(first);
    const left = Math.floor((384 - 67 * 2) / 2);
    const expected = barcodeModules("ean8", "96385074").flatMap((dark) => [dark, dark]);
    expect(first.slice(left, left + 134)).toEqual(expected);
    expect(first.slice(0, left).some(Boolean)).toBe(false);
    expect(first.slice(left + 134).some(Boolean)).toBe(false);
  });

  it("widens the image to a multiple of 8 dots", () => {
    expect(barcodeBitmap("ean8", "96385074", 300, 2, 4).width).toBe(304);
  });
});

describe("the printer's own barcode command", () => {
  const run = (symbology: Symbology, data: string) =>
    new EscPos().barcode(symbology, data, { moduleDots: 2, height: 64 }).bytes();

  it("sends GS H, GS w, GS h and GS k, readable through describe()", () => {
    expect(describeBytes(run("code128", "R100226120200042020"))).toBe(
      "[BARCODE SETUP w=2 h=64 hri=0][BARCODE CODE128 R100226120200042020]",
    );
    expect(describeBytes(run("ean13", "4006381333931"))).toBe(
      "[BARCODE SETUP w=2 h=64 hri=0][BARCODE EAN13 4006381333931]",
    );
    expect(describeBytes(run("ean8", "96385074"))).toBe(
      "[BARCODE SETUP w=2 h=64 hri=0][BARCODE EAN8 96385074]",
    );
    expect(describeBytes(run("code128", "A{1234"))).toContain("[BARCODE CODE128 A{1234]");
  });

  it("gives Code 128 its sets as {B and {C, pairs as byte values, without the check", () => {
    const bytes = run("code128", "R100226120200042020");
    const data = [...bytes.subarray(13)];
    expect(bytes[11]).toBe(73);
    expect(bytes[12]).toBe(data.length);
    expect(data).toEqual([0x7b, 0x42, 0x52, 0x7b, 0x43, 10, 2, 26, 12, 2, 0, 4, 20, 20]);
    expect([...run("ean13", "4006381333931").subarray(9, 13)]).toEqual([0x1d, 0x6b, 67, 12]);
  });

  it("names stray barcode commands one by one", () => {
    const bytes = new EscPos().raw(0x1d, 0x48, 2, 0x1d, 0x77, 3, 0x1d, 0x68, 80).bytes();
    expect(describeBytes(bytes)).toBe("[BARCODE SETUP w=3 h=80 hri=2]");
    const loose = new EscPos().raw(0x1d, 0x48, 0).raw(0x1d, 0x6b, 69, 1, 0x41).bytes();
    expect(describeBytes(loose)).toBe("[BARCODE HRI 0][BARCODE m=69 A]");
    expect(describeBytes(new EscPos().raw(0x1d, 0x77, 2, 0x1d, 0x68, 9).bytes())).toBe(
      "[BARCODE WIDTH 2][BARCODE HEIGHT 9]",
    );
  });
});
