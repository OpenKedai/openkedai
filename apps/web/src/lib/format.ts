import { formatMoney, type Money, parseMoney } from "@openkedai/core";
import { intlTag } from "./i18n";

export type Currency = { code: string; symbol: string; minorUnits: number };

export const MYR: Currency = { code: "MYR", symbol: "RM", minorUnits: 2 };

/** Money for people, e.g. `RM12.90`. Formatting itself lives in core's money module. */
export function money(amount: number, currency: Currency = MYR): string {
  return formatMoney(amount as Money, currency);
}

/** Money as typed in a form, e.g. `12.90` → 1290 sen; null when it isn't a price. */
export function parsePrice(text: string, currency: Currency = MYR): number | null {
  return parseMoney(text.replace(/^\s*RM\s*/i, ""), currency.minorUnits);
}

/** A price in a form field: 1290 → `12.90`. */
export function priceInput(amount: number, currency: Currency = MYR): string {
  return formatMoney(amount as Money, { symbol: "", minorUnits: currency.minorUnits }).replaceAll(
    ",",
    "",
  );
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(intlTag(), { dateStyle: "medium", timeStyle: "short" });
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString(intlTag(), { timeStyle: "short" });
}

/** A day the hub gives as `YYYY-MM-DD`, for people: `Tue, 1 Dec 2026` (in the chosen language). */
export function day(isoDay: string): string {
  const [year, month, date] = isoDay.split("-").map(Number);
  if (!year || !month || !date) return isoDay;
  return new Date(year, month - 1, date).toLocaleDateString(intlTag(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** A month the hub gives as `YYYY-MM`, for people: `November 2026`. */
export function monthName(isoMonth: string): string {
  const [year, month] = isoMonth.split("-").map(Number);
  if (!year || !month) return isoMonth;
  return new Date(year, month - 1, 1).toLocaleDateString(intlTag(), {
    month: "long",
    year: "numeric",
  });
}

/** A local date as `YYYY-MM-DD`. */
export function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function percent(basisPoints: number): string {
  return `${basisPoints / 100}%`;
}
