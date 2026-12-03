import type { MeasureUnit } from "../quantity";
import type { Money } from "./money";

export type CurrencyFormat = {
  symbol: string;
  minorUnits: number;
};

/**
 * Formats money for display, e.g. `RM1,234.50` or `-RM1.29`. This is the only
 * place money is turned into text; locale-aware formatting will build on it.
 */
export function formatMoney(amount: Money, currency: CurrencyFormat): string {
  const { sign, whole, fraction } = parts(amount, currency.minorUnits);
  return `${sign}${currency.symbol}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction}`;
}

/** The price per unit of something sold by weight or length (ADR 0039): `RM12.90/kg`. */
export function formatUnitPrice(price: Money, unit: MeasureUnit, currency: CurrencyFormat): string {
  return `${formatMoney(price, currency)}/${unit}`;
}

/** A plain decimal without symbol or separators, e.g. `1234.50`, for CSV files and spreadsheets. */
export function formatDecimal(amount: Money, minorUnits: number): string {
  const { sign, whole, fraction } = parts(amount, minorUnits);
  return `${sign}${whole}${fraction}`;
}

function parts(amount: Money, minorUnits: number) {
  const digits = String(Math.abs(amount)).padStart(minorUnits + 1, "0");
  const split = digits.length - minorUnits;
  return {
    sign: amount < 0 ? "-" : "",
    whole: digits.slice(0, split),
    fraction: minorUnits > 0 ? `.${digits.slice(split)}` : "",
  };
}
