import { parseReceiptCode } from "../receipt/receipt-code";
import { gs1CheckDigit } from "./gs1";

/**
 * Product codes (ADR 0038): barcodes and SKUs. Every scan, save and import goes through
 * `normalizeCode`, so a code is stored and found in one form whatever the scanner sent.
 */

/** The longest code kept as typed (Code 128 text, a shop's own numbers). */
export const CODE_MAX_LENGTH = 48;
/** The longest SKU. */
export const SKU_MAX_LENGTH = 40;

/** `reserved`: a receipt's code (ADR 0042), which no product may own. */
export type CodeProblem = "empty" | "tooLong" | "characters" | "checkDigit" | "reserved";
export type NormalizedCode = { ok: true; code: string } | { ok: false; reason: CodeProblem };

/** Lengths of GS1 codes (EAN-8, UPC-A, EAN-13, GTIN-14), whose last digit is a check digit. */
const GS1_LENGTHS = new Set([8, 12, 13, 14]);

export { gs1CheckDigit };

/**
 * The stored form of a scanned or typed code. Whitespace and control characters are dropped;
 * a numeric code of 8, 12, 13 or 14 digits must pass the GS1 check digit, a UPC-A becomes the
 * EAN-13 with a leading zero, a GTIN-14 starting with zero becomes its EAN-13, and an EAN-8
 * padded with zeros (00000 before it in 13 digits) becomes the EAN-8 again. Anything
 * else is kept as typed: 1 to 48 printable ASCII characters.
 */
export function normalizeCode(raw: string): NormalizedCode {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: dropping control characters is the point
  const code = raw.replace(/[\s\u0000-\u001f\u007f]/g, "");
  if (code === "") return { ok: false, reason: "empty" };
  if (/^\d+$/.test(code) && GS1_LENGTHS.has(code.length)) {
    const check = gs1CheckDigit(code.slice(0, -1));
    if (Number(code.at(-1)) !== check) return { ok: false, reason: "checkDigit" };
    const gtin13 =
      code.length === 12
        ? `0${code}`
        : code.length === 14 && code[0] === "0"
          ? code.slice(1)
          : code;
    // An EAN-8 sent zero-padded (GS1's GTIN-8 in a longer field) is the EAN-8.
    return {
      ok: true,
      code: gtin13.length === 13 && gtin13.startsWith("00000") ? gtin13.slice(5) : gtin13,
    };
  }
  if (code.length > CODE_MAX_LENGTH) return { ok: false, reason: "tooLong" };
  if (!/^[\x21-\x7e]+$/.test(code)) return { ok: false, reason: "characters" };
  if (parseReceiptCode(code)) return { ok: false, reason: "reserved" };
  return { ok: true, code };
}

/**
 * Whether a normalised code is an EAN-13 in the in-store range 20–29, which scales print with a
 * price or weight in it. Stored and found like any other code until M15b reads them.
 */
export function isScaleCode(code: string): boolean {
  return /^2\d{12}$/.test(code);
}

/** A SKU as stored: trimmed, or null when empty. Throws on one longer than `SKU_MAX_LENGTH`. */
export function normalizeSku(raw: string): string | null {
  const sku = raw.trim();
  if (sku === "") return null;
  if (sku.length > SKU_MAX_LENGTH) {
    throw new RangeError(`A SKU has at most ${SKU_MAX_LENGTH} characters`);
  }
  return sku;
}

/** What SKUs are compared by: they are unique per outlet without regard to case. */
export function skuKey(sku: string): string {
  return sku.toUpperCase();
}
