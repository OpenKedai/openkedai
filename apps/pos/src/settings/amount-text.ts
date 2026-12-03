import { formatMoney, sen } from "@openkedai/core";

/** Shows sen as an editable amount, e.g. 1290 → "12.90". */
export function amountText(amount: number, minorUnits: number): string {
  return formatMoney(sen(amount), { symbol: "", minorUnits }).replaceAll(",", "");
}
