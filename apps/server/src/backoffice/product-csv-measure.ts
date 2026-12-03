import {
  formatMeasure,
  isMeasureUnit,
  MAX_SCALE_CODE,
  type MeasureUnit,
  parseQuantity,
} from "@openkedai/core";

/**
 * The import's columns for items sold by weight or length (ADR 0039): `unit`, `tare` and
 * `scale_code`. Like every column, an empty cell (or no column) keeps the stored value on an
 * update and takes the default on a create: sold by the piece, no tare, no scale code. `each`
 * makes an item sold by the piece again.
 */
export const MEASURE_COLUMNS = ["unit", "tare", "scale_code"] as const;
export type MeasureColumn = (typeof MEASURE_COLUMNS)[number];

export type Measure = { unit: MeasureUnit | null; tare: number; scaleCode: number | null };

type Stored = { unit?: MeasureUnit | null; tare?: number; scaleCode?: number | null };

export function readMeasure(
  cell: (column: MeasureColumn) => string | undefined,
  stored: Stored | undefined,
  error: (column: MeasureColumn, key: string, params?: Record<string, string | number>) => void,
): Measure {
  const measure: Measure = {
    unit: stored?.unit ?? null,
    tare: stored?.tare ?? 0,
    scaleCode: stored?.scaleCode ?? null,
  };
  const unitText = (cell("unit") ?? "").toLowerCase();
  if (unitText === "each") measure.unit = null;
  else if (isMeasureUnit(unitText)) measure.unit = unitText;
  else if (unitText !== "") error("unit", "unit", { value: cell("unit") ?? "" });

  const tareText = cell("tare") ?? "";
  if (tareText !== "") {
    // "0" is no tare; anything else is a measure in the item's unit, like 0.015.
    const tare = /^0+([.,]0*)?$/.test(tareText.trim()) ? 0 : parseQuantity(tareText);
    if (tare === null) error("tare", "tare", { value: tareText });
    else measure.tare = tare;
  }

  const codeText = cell("scale_code") ?? "";
  if (codeText !== "") {
    const code = /^\d{1,7}$/.test(codeText) ? Number(codeText) : 0;
    if (code < 1 || code > MAX_SCALE_CODE) {
      error("scale_code", "scaleCode", { value: codeText, max: MAX_SCALE_CODE });
    } else measure.scaleCode = code;
  }
  return measure;
}

/** The cells an export writes: empty for an item sold by the piece, no tare or no code. */
export function measureCells(product: Stored): [string, string, string] {
  return [
    product.unit ?? "",
    product.tare ? formatMeasure(product.tare) : "",
    product.scaleCode ? String(product.scaleCode) : "",
  ];
}
