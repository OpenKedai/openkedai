import { formatMeasure, MAX_SCALE_CODE, type MeasureUnit, parseQuantity } from "@openkedai/core";
import type { Product } from "@openkedai/db";

/**
 * The product form's "Sold by", tare and scale code on the device (ADR 0039): what was typed,
 * read into what `saveProduct` stores, or which field is wrong.
 */
export type MeasureForm = { unit: MeasureUnit | null; tare: string; scaleCode: string };

export type MeasureValues = { unit: MeasureUnit | null; tare: number; scaleCode: number | null };

export type MeasureRead =
  | ({ ok: true } & MeasureValues)
  | { ok: false; field: "tare" | "scaleCode" };

/** The form's starting text for a product, or a new one (sold by the piece). */
export function measureFormOf(
  product: Pick<Product, "unit" | "tare" | "scaleCode"> | null,
): MeasureForm {
  return {
    unit: product?.unit ?? null,
    tare: product?.unit && product.tare > 0 ? formatMeasure(product.tare) : "",
    scaleCode: product?.scaleCode ? String(product.scaleCode) : "",
  };
}

/**
 * Tare in the unit (`0.015`), empty for none, and only for an item sold by weight or length (an
 * item sold by the piece saves 0); the scale code 1 to 999,999, empty for none. A scale code
 * suits an item sold by the piece too, for price labels.
 */
export function readMeasureForm(form: MeasureForm): MeasureRead {
  let tare = 0;
  if (form.unit && form.tare.trim() !== "") {
    const read = parseQuantity(form.tare);
    if (read === null) return { ok: false, field: "tare" };
    tare = read;
  }
  const code = form.scaleCode.trim();
  let scaleCode: number | null = null;
  if (code !== "") {
    scaleCode = /^\d{1,6}$/.test(code) ? Number(code) : 0;
    if (scaleCode < 1 || scaleCode > MAX_SCALE_CODE) return { ok: false, field: "scaleCode" };
  }
  return { ok: true, unit: form.unit, tare, scaleCode };
}
