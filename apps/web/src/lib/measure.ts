import {
  type CurrencyFormat,
  formatMeasure,
  formatMoney,
  formatQuantity,
  formatUnitPrice,
  MAX_MEASURED_QUANTITY,
  MAX_SCALE_CODE,
  type MeasureUnit,
  type Money,
  parseQuantity,
} from "@openkedai/core";

/**
 * Items sold by weight or length on the back office's pages (ADR 0039). Quantities are
 * thousandths of the unit; formatting and arithmetic are core's. No `i18n` import, so the
 * kitchen display and the guest page can use it, and its tests run in Node.
 */

export type Measured = { price: number; unit?: MeasureUnit | null | undefined };

/** "RM12.90/kg" for an item sold by weight or length, else "RM12.90". */
export function priceText(product: Measured, currency: CurrencyFormat): string {
  return product.unit
    ? formatUnitPrice(product.price as Money, product.unit, currency)
    : formatMoney(product.price as Money, currency);
}

/** "0.346 kg" for a measured quantity, "2" for pieces. */
export function quantityText(quantity: number, unit?: MeasureUnit | null): string {
  return formatQuantity(quantity, unit ?? null);
}

/** A ticket's or bill's line: "0.850 kg Ikan siakap", or "2 × Teh tarik". */
export function lineText(line: { quantity: number; name: string; unit?: MeasureUnit }): string {
  return line.unit
    ? `${formatQuantity(line.quantity, line.unit)} ${line.name}`
    : `${line.quantity} × ${line.name}`;
}

/** A tare in a form field: 15 → "0.015"; none → "". */
export function tareInput(tare: number | undefined): string {
  return tare ? formatMeasure(tare) : "";
}

/** A typed tare in thousandths: "" or "0" is none; null when it isn't a measure. */
export function readTare(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "" || /^0+([.,]0*)?$/.test(trimmed)) return 0;
  const tare = parseQuantity(trimmed);
  return tare !== null && tare <= MAX_MEASURED_QUANTITY ? tare : null;
}

/** A typed scale code: "" is none (null); undefined when it isn't 1 to 999,999. */
export function readScaleCode(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{1,6}$/.test(trimmed)) return undefined;
  const code = Number(trimmed);
  return code >= 1 && code <= MAX_SCALE_CODE ? code : undefined;
}
