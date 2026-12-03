import type { DisplayLine } from "@openkedai/sync";

/**
 * A line's quantity as the customer reads it: `2`, or `0.346 kg` for a weighed item (ADR 0039).
 * The one place quantities are written on the display. A weighed quantity keeps three decimals,
 * as the scale, the till's cart and the receipt write it (`0.300 kg`, never `0.3 kg`); a count
 * without a unit is written as it is (at most three decimals, never rounded into a decimal).
 */
export function quantityText(line: Pick<DisplayLine, "quantity" | "unit">): string {
  if (line.unit) return `${line.quantity.toFixed(3)} ${line.unit}`;
  return Number.isInteger(line.quantity)
    ? String(line.quantity)
    : line.quantity.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}
