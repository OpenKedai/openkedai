import { formatStock, type MeasureUnit, parseStockQuantity } from "@openkedai/core";

/**
 * Stock typed at the till (ADR 0040): pieces as whole numbers or with up to three decimals,
 * measured items in their unit ("12.345" kg), all through core's `parseStockQuantity` into
 * thousandths. The one place the stock screens read and write a quantity field.
 */
export type StockInputKind = "positive" | "zeroOrMore";

/** Thousandths, or null when the text isn't a quantity of that kind (empty, signed, zero…). */
export function readStockInput(
  text: string,
  unit: MeasureUnit | null,
  kind: StockInputKind,
): number | null {
  const trimmed = text.trim();
  if (trimmed === "" || /^[-−]/.test(trimmed)) return null;
  const value = parseStockQuantity(trimmed, unit);
  if (value === null) return null;
  return kind === "positive" && value <= 0 ? null : value;
}

/** A quantity as a field shows it: "12", "1.500", "0.346" (the unit is in the field's label). */
export function stockInputText(thousandths: number): string {
  return formatStock(thousandths, null).replace("−", "-");
}
