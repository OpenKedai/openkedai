import type { BasisPoints, Money } from "./money";
import { sen } from "./money";

/**
 * The whole part of an amount: plain digits ("1234"), or digits grouped in thousands from the
 * left ("1,234,567"), where the first group is one to three digits without a leading zero and
 * every later group is exactly three. A comma anywhere else ("3,45", "1,2345", "1234,567",
 * "0,500", or after the decimal point) is a decimal comma or a typo, never a thousands
 * separator, so the amount is refused rather than read a hundred times too large.
 */
const WHOLE = String.raw`(\d*|[1-9]\d{0,2}(?:,\d{3})+)`;
const WHOLE_REQUIRED = String.raw`(\d+|[1-9]\d{0,2}(?:,\d{3})+)`;

/**
 * Reads an amount typed by a person ("12.90", "12.9", "1,234.50") as integer
 * minor units, without floating point. Returns null for anything else, including
 * a comma that isn't a thousands separator and an amount too large to hold exactly.
 */
export function parseMoney(text: string, minorUnits: number): Money | null {
  const pattern =
    minorUnits > 0
      ? new RegExp(`^(-?)${WHOLE}(?:\\.(\\d{0,${minorUnits}}))?$`)
      : new RegExp(`^(-?)${WHOLE_REQUIRED}()$`);
  const match = pattern.exec(text.trim());
  if (!match) return null;
  const [, sign, grouped = "", fraction = ""] = match;
  const whole = grouped.replaceAll(",", "");
  if (whole === "" && fraction === "") return null;
  const digits = `${whole}${fraction.padEnd(minorUnits, "0")}`;
  const value = Number.parseInt(digits, 10);
  // More digits than a number holds exactly: not an amount anyone can be charged.
  if (!Number.isSafeInteger(value)) return null;
  return sen(sign === "-" ? -value : value);
}

/** Reads a percentage typed by a person ("10", "10.5") as basis points (1000, 1050), 0–100%. */
export function parseRate(text: string): BasisPoints | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = "", fraction = ""] = match;
  const basisPoints = Number.parseInt(`${whole}${fraction.padEnd(2, "0")}`, 10);
  return basisPoints <= 10_000 ? basisPoints : null;
}

/** Formats basis points as a percentage: 1000 → "10%", 1050 → "10.5%". */
export function formatRate(basisPoints: BasisPoints): string {
  const whole = Math.floor(basisPoints / 100);
  const fraction = String(basisPoints % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}%` : `${whole}%`;
}
