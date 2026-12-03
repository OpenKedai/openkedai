/**
 * Stock takes by CSV, and the stock exports (ADR 0040). Pure: the route gives the products and
 * levels, and writes what the preview found.
 */
import {
  formatDecimal,
  formatStock,
  type MeasureUnit,
  normalizeCode,
  parseStockQuantity,
  type StockRow,
  sen,
  skuKey,
} from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { csv } from "./csv";
import { IMPORT_LIMITS } from "./product-csv";
import { cellText, type FileError, parseCsv } from "./product-csv-parse";
import type { RowError } from "./product-csv-types";
import type { StockRowView } from "./stock";

/** The columns a stock take file may have; `name` is only for people and is ignored. */
export const COUNT_COLUMNS = ["id", "sku", "barcode", "name", "counted"] as const;

export type CountPreviewRow = {
  line: number;
  productId?: string;
  name?: string;
  unit?: MeasureUnit | null;
  counted?: number;
  expected?: number;
  difference?: number;
  errors: RowError[];
};

export type CountPreview = {
  fileErrors: FileError[];
  rows: CountPreviewRow[];
  summary: { rows: number; changes: number; unchanged: number; error: number };
};

/**
 * Reads a stock take file against the catalog: each row names an item by `id`, else `sku`, else
 * `barcode` (as the product import), and gives what was `counted` in the item's unit.
 * `products` are the active products; `groups` the parents with active variants.
 */
export function planCounts(
  text: string,
  products: readonly Product[],
  hasVariants: ReadonlySet<string>,
  levels: ReadonlyMap<string, number>,
): CountPreview {
  const preview: CountPreview = {
    fileErrors: [],
    rows: [],
    summary: { rows: 0, changes: 0, unchanged: 0, error: 0 },
  };
  const parsed = parseCsv(text);
  if ("key" in parsed) return { ...preview, fileErrors: [parsed] };
  const columns = parsed.header.map((name) => name.toLowerCase());
  const at = (name: (typeof COUNT_COLUMNS)[number]) => columns.indexOf(name);
  if (at("counted") < 0) {
    preview.fileErrors.push({ key: "office.import.error.column", params: { column: "counted" } });
  }
  if (at("id") < 0 && at("sku") < 0 && at("barcode") < 0) {
    preview.fileErrors.push({ key: "office.import.error.column", params: { column: "id" } });
  }
  if (parsed.records.length > IMPORT_LIMITS.rows) {
    preview.fileErrors.push({
      key: "office.import.error.tooMany",
      params: { max: IMPORT_LIMITS.rows },
    });
  }
  if (preview.fileErrors.length > 0) return preview;

  const byId = new Map(products.map((p) => [p.id, p]));
  const bySku = new Map<string, Product[]>();
  const byCode = new Map<string, Product[]>();
  for (const product of products) {
    if (product.sku)
      bySku.set(skuKey(product.sku), [...(bySku.get(skuKey(product.sku)) ?? []), product]);
    for (const code of product.barcodes) byCode.set(code, [...(byCode.get(code) ?? []), product]);
  }
  const seen = new Map<string, number>();
  for (const record of parsed.records) {
    const cell = (name: (typeof COUNT_COLUMNS)[number]) =>
      at(name) < 0 ? "" : cellText(record.cells[at(name)]);
    const row: CountPreviewRow = { line: record.line, errors: [] };
    const error = (column: string, key: string, params?: RowError["params"]) =>
      row.errors.push({ column, key: `office.stock.error.${key}`, ...(params && { params }) });
    let matches: Product[] = [];
    let column = "id";
    if (cell("id")) matches = byId.has(cell("id")) ? [byId.get(cell("id")) as Product] : [];
    else if (cell("sku")) {
      column = "sku";
      matches = bySku.get(skuKey(cell("sku"))) ?? [];
    } else if (cell("barcode")) {
      column = "barcode";
      const code = normalizeCode(cell("barcode"));
      matches = code.ok ? (byCode.get(code.code) ?? []) : [];
    }
    const product = matches.length === 1 ? matches[0] : undefined;
    if (matches.length > 1) error(column, "ambiguous", { count: matches.length });
    else if (!product) error(column, "noProduct");
    if (product) {
      Object.assign(row, { productId: product.id, name: product.name, unit: product.unit });
      if (hasVariants.has(product.id)) error(column, "variantParent", { product: product.name });
      else if (!product.trackStock) error(column, "untracked", { product: product.name });
      const other = seen.get(product.id);
      if (other !== undefined) error(column, "duplicate", { line: other });
      else seen.set(product.id, record.line);
    }
    const countedText = cell("counted");
    const counted = parseStockQuantity(countedText, product?.unit ?? null);
    if (counted === null || counted < 0) error("counted", "counted", { value: countedText });
    else if (product) {
      const expected = levels.get(product.id) ?? 0;
      Object.assign(row, { counted, expected, difference: counted - expected });
    }
    preview.rows.push(row);
    preview.summary.rows += 1;
    if (row.errors.length > 0) preview.summary.error += 1;
    else if (row.difference === 0) preview.summary.unchanged += 1;
    else preview.summary.changes += 1;
  }
  return preview;
}

/** Stock in a CSV cell: the item's unit left out, an ASCII minus so spreadsheets read a number. */
export function csvStock(thousandths: number): string {
  return formatStock(thousandths, null).replace("\u2212", "-");
}

/** The stock page as CSV: one row per tracked product, quantities in its unit. */
export function stockLevelsCsv(rows: readonly StockRowView[], minorUnits: number): string {
  const money = (value: number | null) =>
    value === null ? "" : formatDecimal(sen(value), minorUnits);
  return csv(
    [
      "product_id",
      "name",
      "variant",
      "sku",
      "unit",
      "on_hand",
      "low_stock",
      "state",
      "cost",
      "value",
    ],
    rows.map((row) => [
      row.productId,
      row.parentName ?? row.name,
      row.variantLabel ?? "",
      row.sku ?? "",
      row.unit ?? "",
      csvStock(row.onHand),
      row.lowStock === null ? "" : csvStock(row.lowStock),
      row.state,
      money(row.cost),
      money(row.value),
    ]),
  );
}

/** Movements as CSV, oldest first, with staff and device names. */
export function stockMovementsCsv(
  rows: readonly StockRow[],
  names: {
    products: ReadonlyMap<string, string>;
    staff: ReadonlyMap<string, string>;
    devices: ReadonlyMap<string, string>;
  },
): string {
  return csv(
    [
      "occurred_at",
      "product_id",
      "name",
      "kind",
      "delta",
      "quantity",
      "expected",
      "reason",
      "note",
      "reference",
      "staff",
      "device",
    ],
    rows.map((row) => [
      row.occurredAt,
      row.productId,
      names.products.get(row.productId) ?? "",
      row.kind,
      csvStock(row.delta),
      csvStock(row.quantity),
      row.expected === undefined ? "" : csvStock(row.expected),
      row.reason ?? "",
      row.note ?? "",
      row.reference ?? row.supplier ?? "",
      names.staff.get(row.staffId) ?? row.staffId,
      row.deviceId ? (names.devices.get(row.deviceId) ?? row.deviceId) : "",
    ]),
  );
}
