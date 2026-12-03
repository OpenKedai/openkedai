/**
 * Quantities sold by weight or length (ADR 0039). A measured quantity is a whole number of
 * thousandths of its unit: grams, millilitres or millimetres. Pieces stay whole numbers.
 */

export const MEASURE_UNITS = ["kg", "l", "m"] as const;
export type MeasureUnit = (typeof MEASURE_UNITS)[number];
/** Every measured quantity is in thousandths of its unit (g, ml, mm). */
export const MEASURE_SCALE = 1000;
/** The most on one line: 1,000 kg, l or m. */
export const MAX_MEASURED_QUANTITY = 1_000_000;

export function isMeasureUnit(value: unknown): value is MeasureUnit {
  return typeof value === "string" && (MEASURE_UNITS as readonly string[]).includes(value);
}

/** Digits, then at most one point or comma with up to three digits after it. ASCII only. */
const MEASURE_TEXT = /^(\d*)(?:[.,](\d{0,3}))?$/;

/**
 * A typed measure in the unit: "0.346" → 346, "1,5" → 1500 (a comma is a decimal point),
 * "2" → 2000, " 0.25 " → 250. Null for empty, more than 3 decimals, a second separator,
 * grouping ("1,000.5"), signs, zero, or more than MAX_MEASURED_QUANTITY. A comma is never a
 * thousands separator: "1,000" is one.
 */
export function parseQuantity(text: string): number | null {
  const match = MEASURE_TEXT.exec(text.trim());
  if (!match) return null;
  // The whole part always takes part in the match (it may be empty); the fraction may not.
  const whole = match[1] as string;
  const fraction = match[2] ?? "";
  if (whole === "" && fraction === "") return null;
  // Digits only, so Number() is exact here or far above the cap (even Infinity), never wrong.
  const quantity = Number(`0${whole}`) * MEASURE_SCALE + Number(fraction.padEnd(3, "0"));
  return quantity >= 1 && quantity <= MAX_MEASURED_QUANTITY ? quantity : null;
}

/** 346 → "0.346"; 1500 → "1.500"; always three decimals, "." as the point (all three languages). */
export function formatMeasure(thousandths: number): string {
  if (!Number.isSafeInteger(thousandths) || thousandths < 0) {
    throw new RangeError(`A measure is a whole number of thousandths, got ${thousandths}`);
  }
  const digits = String(thousandths).padStart(4, "0");
  return `${digits.slice(0, -3)}.${digits.slice(-3)}`;
}

/** (346, "kg") → "0.346 kg"; (2) or (2, null) → "2". Unit symbols are never translated. */
export function formatQuantity(quantity: number, unit?: MeasureUnit | null): string {
  return unit ? `${formatMeasure(quantity)} ${unit}` : String(quantity);
}

/** Gross reading less tare, both thousandths; null when the result is zero or less. */
export function netQuantity(gross: number, tare: number): number | null {
  const net = gross - tare;
  return net > 0 ? net : null;
}

/** How many split units a line has (ADR 0039): 1 for a measured line, else its quantity. */
export function splitUnitsOf(line: { quantity: number; unit?: MeasureUnit | undefined }): number {
  return line.unit ? 1 : line.quantity;
}
