import {
  formatStock,
  type MeasureUnit,
  parseStockQuantity,
  type StockRow,
  type StockState,
} from "@openkedai/core";

/**
 * Stock in the back office (ADR 0040): the hub's stock API, and quantities as people see and
 * type them. Stock counts thousandths: one piece is 1,000, a measured item counts thousandths of
 * its unit. No `i18n` import, so the tests run in Node.
 */

export type StockFilter = "all" | "low" | "negative";

/** One tracked item on the stock page (`GET /api/admin/stock`). Money in sen. */
export type StockRowView = {
  productId: string;
  name: string;
  parentId: string | null;
  parentName: string | null;
  variantLabel: string | null;
  sku: string | null;
  unit: MeasureUnit | null;
  onHand: number;
  lowStock: number | null;
  state: StockState;
  cost: number | null;
  value: number | null;
};

export type StockPage = {
  rows: StockRowView[];
  /** Over every tracked item, whatever the filter. */
  totals: { products: number; low: number; negative: number; value: number; withoutCost: number };
  asOf: string;
};

export type Movement = StockRow & { staffName: string; deviceName: string | null };
export type MovementPage = { rows: Movement[]; more: boolean };

export type CountPreviewRow = {
  line: number;
  productId?: string;
  name?: string;
  unit?: MeasureUnit | null;
  counted?: number;
  expected?: number;
  difference?: number;
  errors: { column?: string; key: string; params?: Record<string, string | number> }[];
};

/** `POST /api/admin/stock/count/preview`: a stock take file checked against stock now. */
export type CountPreview = {
  fileErrors: { key: string; params?: Record<string, string | number> }[];
  rows: CountPreviewRow[];
  summary: { rows: number; changes: number; unchanged: number; error: number };
  fingerprint: string;
  staleDevices: { name: string; lastSeenAt: string | null }[];
};

export function movementsPath(productId: string, before?: string): string {
  const query = before ? `?before=${encodeURIComponent(before)}&limit=50` : "?limit=50";
  return `/api/admin/stock/products/${encodeURIComponent(productId)}/movements${query}`;
}

/** The `before` of the page after this row (the hub's `historyCursor`). */
export function cursorOf(row: { occurredAt: string; id: string }): string {
  return `${row.occurredAt}\u0000${row.id}`;
}

/** Stock as shown: "24", "−2", "12.345 kg". The one place quantities are written for people. */
export function quantityText(thousandths: number, unit: MeasureUnit | null | undefined): string {
  return formatStock(thousandths, unit ?? null);
}

/** A difference with its sign: "+3", "−2", "0", "+0.250 kg". */
export function differenceText(thousandths: number, unit: MeasureUnit | null | undefined): string {
  return `${thousandths > 0 ? "+" : ""}${quantityText(thousandths, unit)}`;
}

/** A quantity in a form field, without its unit: 12500 → "12.500", 3000 → "3". */
export function quantityInput(thousandths: number | null | undefined): string {
  return thousandths === null || thousandths === undefined ? "" : formatStock(thousandths, null);
}

export type QuantityRule = "positive" | "zeroOrMore" | "notZero";

/**
 * A quantity as typed, in thousandths of the item's unit ("12", "0.5", "1,250"); null when it
 * isn't one or breaks the rule: received goods are positive, counts and low levels zero or
 * more, an adjustment anything but zero. The one place the pages read typed quantities.
 */
export function readQuantity(
  text: string,
  unit: MeasureUnit | null | undefined,
  rule: QuantityRule,
): number | null {
  const value = parseStockQuantity(text, unit ?? null);
  if (value === null) return null;
  if (rule === "positive" && value <= 0) return null;
  if (rule === "zeroOrMore" && value < 0) return null;
  if (rule === "notZero" && value === 0) return null;
  return value;
}

/** Variants sit under their parent: "T-shirt · Red / L" for a variant, else the name. */
export function stockName(row: Pick<StockRowView, "name" | "parentName" | "variantLabel">): {
  name: string;
  variant: string | null;
} {
  if (row.parentName && row.variantLabel)
    return { name: row.parentName, variant: row.variantLabel };
  return { name: row.name, variant: null };
}
