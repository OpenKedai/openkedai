import { gs1CheckDigit } from "./gs1";

/**
 * Shop-made barcodes (ADR 0042): EAN-13 in GS1's restricted-circulation range 040–049, `04`, a
 * three-digit segment, a seven-digit count and the check digit. Each device draws from its own
 * segment (its number: `T2` → 002), so two offline devices never make the same code; segment 000
 * is the hub's (the back office) and the sample goods'. The outlet's barcode rows are the counter.
 */

export const GENERATED_PREFIX = "04";
export const HUB_SEGMENT = 0;
const MAX_SEGMENT = 999;
const MAX_COUNT = 9_999_999;

/** The segment of a device code: `T2` → 2; null for anything else or above 999. */
export function deviceSegment(deviceCode: string): number | null {
  const match = /^T([1-9]\d{0,2})$/.exec(deviceCode);
  return match ? Number(match[1]) : null;
}

/** The code with this segment and count: 13 digits, check included. */
export function generatedCode(segment: number, count: number): string {
  if (!Number.isInteger(segment) || segment < 0 || segment > MAX_SEGMENT) {
    throw new RangeError("A segment is 0 to 999");
  }
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new RangeError("A count is 1 to 9,999,999");
  }
  const digits = `${GENERATED_PREFIX}${String(segment).padStart(3, "0")}${String(count).padStart(7, "0")}`;
  return `${digits}${gs1CheckDigit(digits)}`;
}

/** The segment and count of a code in this range with a right check digit, or null. */
export function readGeneratedCode(code: string): { segment: number; count: number } | null {
  const match = /^04(\d{3})(\d{7})(\d)$/.exec(code);
  if (!match || gs1CheckDigit(code.slice(0, -1)) !== Number(match[3])) return null;
  return { segment: Number(match[1]), count: Number(match[2]) };
}

/**
 * One past the segment's highest code among `existing` (so codes already present, an older
 * label's included, are never made again); throws RangeError when the segment is full.
 */
export function nextGeneratedCode(segment: number, existing: Iterable<string>): string {
  let highest = 0;
  for (const code of existing) {
    const read = readGeneratedCode(code);
    if (read && read.segment === segment && read.count > highest) highest = read.count;
  }
  if (highest >= MAX_COUNT) throw new RangeError(`Segment ${segment} has no codes left`);
  return generatedCode(segment, highest + 1);
}
