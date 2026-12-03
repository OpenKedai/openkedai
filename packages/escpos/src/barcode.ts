import type { Bitmap } from "./builder";

/** The barcodes OpenKedai prints (ADR 0042). */
export type Symbology = "ean13" | "ean8" | "code128";

/** The longest code Code 128 prints here: a stored product code's limit (ADR 0038). */
const CODE128_MAX = 48;
/** Quiet zone on each side, in modules (ADR 0042). */
const QUIET = 10;

// EAN: the left half's odd (L) and even (G) parity patterns; the right half is L inverted.
const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011"].concat([
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
]);
const EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101"].concat([
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
]);
/** The parity of the left six digits, by an EAN-13's first digit (L = 0, G = 1). */
const EAN13_PARITY = ["000000", "001011", "001101", "001110", "010011"].concat([
  "011001",
  "011100",
  "010101",
  "010110",
  "011010",
]);

/** Bar and space widths of Code 128's symbols 0–105, then the stop (106). */
export const CODE128_PATTERNS: readonly string[] = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 " +
  "221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 " +
  "221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 " +
  "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 " +
  "231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 " +
  "231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 " +
  "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 " +
  "112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
  "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
  "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 " +
  "114131 311141 411131 211412 211214 211232 2331112"
).split(" ");

export const CODE128 = { codeC: 99, codeB: 100, startB: 104, startC: 105, stop: 106 } as const;

/** The GS1 check digit (mod 10, weights 3 and 1 from the right) of `digits`. */
export function gs1CheckDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const digit = Number(digits[digits.length - 1 - i]);
    sum += i % 2 === 0 ? digit * 3 : digit;
  }
  return (10 - (sum % 10)) % 10;
}

function checkEan(data: string, length: 8 | 13): void {
  if (data.length !== length || !/^\d+$/.test(data)) {
    throw new RangeError(`An EAN-${length} is ${length} digits`);
  }
  if (gs1CheckDigit(data.slice(0, -1)) !== Number(data.at(-1))) {
    throw new RangeError(`Wrong check digit in ${data}`);
  }
}

function eanModules(data: string): string {
  const digits = [...data].map(Number);
  const half = data.length === 13 ? 6 : 4;
  const [first, ...rest] = data.length === 13 ? digits : [0, ...digits];
  const parity = data.length === 13 ? (EAN13_PARITY[first ?? 0] ?? "") : "0000";
  const left = rest.slice(0, half).map((d, i) => (parity[i] === "1" ? EAN_G[d] : EAN_L[d]));
  const right = rest
    .slice(half)
    .map((d) => [...(EAN_L[d] ?? "")].map((bit) => (bit === "1" ? "0" : "1")).join(""));
  return `101${left.join("")}01010${right.join("")}101`;
}

/** Set B carries printable ASCII. */
const printable = (text: string) => /^[\x20-\x7e]+$/.test(text);

/**
 * Code 128's symbol values for `data`, start to stop with the check symbol: digits in runs of
 * four or more go in set C (an even count; an odd run leaves its first digit in B), everything
 * else in set B.
 */
export function code128Symbols(data: string): number[] {
  if (!printable(data) || data.length > CODE128_MAX) {
    throw new RangeError("Code 128 here carries 1 to 48 printable ASCII characters");
  }
  const values: number[] = [];
  let set: "B" | "C" | undefined;
  const use = (next: "B" | "C") => {
    if (set === next) return;
    if (set === undefined) values.push(next === "B" ? CODE128.startB : CODE128.startC);
    else values.push(next === "B" ? CODE128.codeB : CODE128.codeC);
    set = next;
  };
  for (const run of data.match(/\d{4,}|\D+|\d{1,3}/g) ?? []) {
    let text = run;
    if (/^\d{4,}$/.test(run)) {
      if (run.length % 2 === 1) {
        use("B");
        values.push(run.charCodeAt(0) - 32);
        text = run.slice(1);
      }
      use("C");
      for (let i = 0; i < text.length; i += 2) values.push(Number(text.slice(i, i + 2)));
      continue;
    }
    use("B");
    for (const char of text) values.push(char.charCodeAt(0) - 32);
  }
  const check = values.reduce((sum, value, i) => sum + value * Math.max(1, i), 0) % 103;
  return [...values, check, CODE128.stop];
}

function widthsToModules(widths: string): string {
  let out = "";
  for (const [i, width] of [...widths].entries()) out += (i % 2 === 0 ? "1" : "0").repeat(+width);
  return out;
}

/** Bars and spaces as module widths, quiet zones excluded; throws RangeError on bad data. */
export function barcodeModules(symbology: Symbology, data: string): boolean[] {
  let pattern: string;
  if (symbology === "code128") {
    pattern = code128Symbols(data)
      .map((value) => widthsToModules(CODE128_PATTERNS[value] ?? ""))
      .join("");
  } else {
    checkEan(data, symbology === "ean13" ? 13 : 8);
    pattern = eanModules(data);
  }
  return [...pattern].map((bit) => bit === "1");
}

/**
 * Which symbology prints a stored code: 13 digits → ean13 (UPC-A is stored as its EAN-13),
 * 8 digits → ean8, other printable ASCII → code128; null if Code 128 can't carry it.
 */
export function symbologyFor(code: string): Symbology | null {
  const valid = (length: 8 | 13) => {
    try {
      checkEan(code, length);
      return true;
    } catch {
      return false;
    }
  };
  if (valid(13)) return "ean13";
  if (valid(8)) return "ean8";
  return printable(code) && code.length <= CODE128_MAX ? "code128" : null;
}

/**
 * The widest module (3, else 2 dots) at which the code plus 10-module quiet zones fits `dots`;
 * null when even 2 doesn't fit (the caller prints no bars).
 */
export function moduleDotsFor(symbology: Symbology, data: string, dots: number): 2 | 3 | null {
  const width = barcodeModules(symbology, data).length + QUIET * 2;
  if (width * 3 <= dots) return 3;
  return width * 2 <= dots ? 2 : null;
}

/** The code as a 1-bit image `width` dots wide, centred, `height` dots tall. */
export function barcodeBitmap(
  symbology: Symbology,
  data: string,
  width: number,
  moduleDots: number,
  height: number,
): Bitmap {
  const modules = barcodeModules(symbology, data);
  const bitmapWidth = Math.ceil(width / 8) * 8;
  const rowBytes = bitmapWidth / 8;
  const left = Math.max(0, Math.floor((bitmapWidth - modules.length * moduleDots) / 2));
  const row = new Uint8Array(rowBytes);
  for (const [i, dark] of modules.entries()) {
    if (!dark) continue;
    for (let dx = 0; dx < moduleDots; dx++) {
      const x = left + i * moduleDots + dx;
      if (x >= bitmapWidth) break;
      row[x >> 3] = (row[x >> 3] ?? 0) | (0x80 >> (x & 7));
    }
  }
  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) out.set(row, y * rowBytes);
  return { width: bitmapWidth, height, data: out };
}
