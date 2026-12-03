/**
 * Stock quantities (ADR 0040): every product's stock counts thousandths. One piece is 1,000; a
 * measured product (ADR 0039) counts thousandths of its unit.
 */
import { formatMeasure, type MeasureUnit } from "../quantity";

export const STOCK_SCALE = 1000;
/** Reasons for an adjustment. Stored as written: a newer release may add codes (ADR 0040). */
export const STOCK_REASONS = [
  "damaged",
  "expired",
  "lost",
  "stolen",
  "found",
  "used",
  "correction",
  "other",
] as const;
export type StockReason = (typeof STOCK_REASONS)[number];
/** Lines per stock event. */
export const MAX_STOCK_LINES = 500;
/** The most thousandths, either way, on one line: a billion pieces. */
export const MAX_STOCK_QUANTITY = 1_000_000_000_000;

export function isStockReason(value: unknown): value is StockReason {
  return typeof value === "string" && (STOCK_REASONS as readonly string[]).includes(value);
}

/** An optional sign (`-` or `−`), digits, then at most one point or comma and three digits. */
const STOCK_TEXT = /^([-−]?)(\d*)(?:[.,](\d{0,3}))?$/;

/**
 * Typed stock in thousandths: "12" → 12000, "1.5" or "1,5" → 1500, "0" → 0, "-2" or "−2" →
 * −2000. Pieces and measured products read the same way (a whole number is that many pieces,
 * kg, l or m), so an exported level reads back as itself whatever the unit. Null for empty
 * text, more than three decimals, grouping, or more than MAX_STOCK_QUANTITY either way. Callers
 * refuse signs or zero where they make no sense.
 */
export function parseStockQuantity(text: string, _unit: MeasureUnit | null): number | null {
  const match = STOCK_TEXT.exec(text.trim());
  if (!match) return null;
  const whole = match[2] as string;
  const fraction = match[3] ?? "";
  if (whole === "" && fraction === "") return null;
  // Digits only: exact, or far above the cap (even Infinity), never wrong.
  const magnitude = Number(`0${whole}`) * STOCK_SCALE + Number(fraction.padEnd(3, "0"));
  if (magnitude > MAX_STOCK_QUANTITY) return null;
  return match[1] === "" || magnitude === 0 ? magnitude : -magnitude;
}

/**
 * Stock as shown: (12000, null) → "12"; (−2000, null) → "−2"; (1500, null) → "1.500";
 * (346, "kg") → "0.346 kg". Negatives take a minus sign (U+2212).
 */
export function formatStock(thousandths: number, unit: MeasureUnit | null): string {
  if (!Number.isSafeInteger(thousandths)) {
    throw new RangeError(`Stock is a whole number of thousandths, got ${thousandths}`);
  }
  const sign = thousandths < 0 ? "−" : "";
  const magnitude = Math.abs(thousandths);
  if (unit) return `${sign}${formatMeasure(magnitude)} ${unit}`;
  const text =
    magnitude % STOCK_SCALE === 0 ? String(magnitude / STOCK_SCALE) : formatMeasure(magnitude);
  return `${sign}${text}`;
}
