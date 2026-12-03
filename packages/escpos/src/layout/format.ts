import { type CurrencyFormat, formatMoney, type Money } from "@openkedai/core";

/** Amount without the currency symbol, for receipt columns: 1290 → "12.90". */
export function amount(value: Money, currency: CurrencyFormat): string {
  return formatMoney(value, { ...currency, symbol: "" });
}

/** "2026-10-27T12:30:00+08:00" → "27/10/2026 12:30", in the device's local time as recorded. */
export function dateTime(iso: string): string {
  const [date = "", time = ""] = iso.split("T");
  return `${day(date)} ${time.slice(0, 5)}`;
}

/** "2026-10-27" → "27/10/2026", the way Malaysians write a date (also on screens). */
export function day(date: string): string {
  const [year, month, dayOfMonth] = date.split("-");
  return `${dayOfMonth}/${month}/${year}`;
}
