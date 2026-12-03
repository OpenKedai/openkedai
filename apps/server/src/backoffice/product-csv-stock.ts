import {
  formatDecimal,
  formatStock,
  type MeasureUnit,
  parseMoney,
  parseStockQuantity,
  sen,
  skuKey,
} from "@openkedai/core";
import { MAX_VARIANT_LABEL } from "@openkedai/db";
import type {
  ImportContext,
  LaterValues,
  ProductState,
  RowError,
  StockFields,
} from "./product-csv-types";

/**
 * The import's stock columns (ADR 0040): `track_stock`, `low_stock`, `stock` (on hand: opening
 * stock or a recount), `cost`, `parent` (the id or SKU of the product this one is a variant of)
 * and `variant_label`. An empty cell keeps the stored value on an update; `none` clears
 * `low_stock`, `parent` and `variant_label`. Quantities are in the item's unit (pieces, kg, l or
 * m), read by `parseStockQuantity`. Another system's file gives cost and stock through
 * `SourceRow.later`; stock there switches tracking on.
 */
export const STOCK_COLUMNS = [
  "track_stock",
  "low_stock",
  "stock",
  "cost",
  "parent",
  "variant_label",
] as const;
export type StockColumn = (typeof STOCK_COLUMNS)[number];

type ErrorFn = (column: string, key: string, params?: RowError["params"]) => void;

export type StockRead = StockFields & {
  /** The parent cell as written, resolved across rows by `resolveParents`. */
  parentText: string | undefined;
  stock?: { counted: number; expected: number };
  cost?: number;
};

export function readStock(
  cell: (column: StockColumn) => string | undefined,
  input: {
    stored: ProductState | undefined;
    later: LaterValues | undefined;
    unit: MeasureUnit | null;
    flag: (column: "track_stock") => boolean | undefined;
    decimalComma: boolean;
    context: ImportContext;
  },
  error: ErrorFn,
): StockRead {
  const { stored, later, unit, context } = input;
  const stockText = cell("stock") ?? later?.stock ?? "";
  let trackStock = input.flag("track_stock") ?? stored?.trackStock ?? false;
  // Another system's file has no tracking column: its stock means the shop tracks it.
  if (cell("stock") === undefined && stockText !== "") trackStock = true;

  let lowStock = stored?.lowStock ?? null;
  const lowText = cell("low_stock") ?? "";
  if (lowText.toLowerCase() === "none") lowStock = null;
  else if (lowText !== "") {
    const low = parseStockQuantity(lowText, unit);
    if (low === null || low < 0) error("low_stock", "lowStock", { value: lowText });
    else lowStock = low;
  }

  let variantLabel = stored?.variantLabel ?? null;
  const labelText = cell("variant_label") ?? "";
  if (labelText.toLowerCase() === "none") variantLabel = null;
  else if (labelText.length > MAX_VARIANT_LABEL) {
    error("variant_label", "variantLabel", { max: MAX_VARIANT_LABEL });
  } else if (labelText !== "") variantLabel = labelText;

  const read: StockRead = {
    trackStock,
    lowStock,
    parentId: stored?.parentId ?? null,
    variantLabel,
    parentText: cell("parent") || undefined,
  };

  if (stockText !== "") {
    const counted = parseStockQuantity(stockText, unit);
    const expected = stored ? (context.onHand?.get(stored.id) ?? 0) : 0;
    if (counted === null) error("stock", "stock", { value: stockText });
    else if (counted !== expected) {
      if (counted < 0) error("stock", "stock", { value: stockText });
      else if (!trackStock) error("stock", "stockUntracked");
      else read.stock = { counted, expected };
    }
  }

  const costText = cell("cost") ?? "";
  let cost: number | undefined;
  if (costText !== "") {
    const decimal = input.decimalComma ? costText.replace(/^(\d+),(\d+)$/, "$1.$2") : costText;
    const money = parseMoney(decimal, context.pack.currency.minorUnits);
    if (money === null || money < 0 || !Number.isSafeInteger(money)) {
      error("cost", "cost", { value: costText });
    } else cost = money;
  } else if (typeof later?.cost === "number") cost = later.cost;
  if (cost !== undefined && cost !== (stored ? context.costs?.get(stored.id) : undefined)) {
    read.cost = cost;
  }
  return read;
}

/** A planned row as `resolveParents` needs it. */
export type ParentRow = {
  record: { line: number };
  stored: ProductState | undefined;
  values: { sku: string | null; parentId: string | null };
  parentText: string | undefined;
  errors: RowError[];
};

/**
 * Turns each row's `parent` cell into a product id: a product's id, else the SKU of a row in the
 * file, else the SKU of a product in the catalog. A parent the file creates is `line:<n>`. One
 * level only: a parent can't be a variant, and a product with variants can't become one.
 */
export function resolveParents(rows: ParentRow[], context: ImportContext): void {
  const error = (row: ParentRow, value: string) =>
    row.errors.push({ column: "parent", key: "office.import.error.parent", params: { value } });
  const selfOf = (row: ParentRow) => row.stored?.id ?? `line:${row.record.line}`;
  const byId = new Map(context.products.map((product) => [product.id, product]));
  const inFile = new Map(rows.filter((row) => row.stored).map((row) => [row.stored?.id, row]));
  const fileSkus = new Map<string, ParentRow>();
  for (const row of rows) if (row.values.sku) fileSkus.set(skuKey(row.values.sku), row);
  const catalogSkus = new Map<string, ProductState>();
  for (const product of context.products) {
    if (product.sku && !inFile.has(product.id)) catalogSkus.set(skuKey(product.sku), product);
  }

  const targets = new Map<ParentRow, { id: string; row?: ParentRow }>();
  for (const row of rows) {
    const text = row.parentText;
    if (text === undefined) continue;
    if (text.toLowerCase() === "none") {
      row.values.parentId = null;
      continue;
    }
    const product = byId.get(text);
    const fileRow = product ? inFile.get(product.id) : fileSkus.get(skuKey(text));
    const catalog = product ?? catalogSkus.get(skuKey(text));
    if (fileRow) targets.set(row, { id: selfOf(fileRow), row: fileRow });
    else if (catalog) targets.set(row, { id: catalog.id });
    else error(row, text);
  }
  for (const [row, target] of targets) row.values.parentId = target.id;

  // Who has variants once the file is saved.
  const parents = new Set<string>();
  for (const product of context.products) {
    if (product.parentId && !inFile.has(product.id)) parents.add(product.parentId);
  }
  for (const row of rows) if (row.values.parentId) parents.add(row.values.parentId);
  for (const row of rows) {
    const parentId = row.values.parentId;
    if (!parentId || row.errors.some((e) => e.column === "parent")) continue;
    const target = targets.get(row);
    const targetParent = target?.row
      ? target.row.values.parentId
      : (byId.get(parentId)?.parentId ?? null);
    if (parentId === selfOf(row) || targetParent || parents.has(selfOf(row))) {
      error(row, row.parentText ?? parentId);
    }
  }
}

/** The cells an export writes, in `STOCK_COLUMNS` order. Stock only for tracked products. */
export function stockCells(
  product: ProductState,
  onHand: number | undefined,
  cost: number | undefined,
  minorUnits: number,
): string[] {
  return [
    product.trackStock ? "yes" : "no",
    product.lowStock === null || product.lowStock === undefined
      ? ""
      : formatStock(product.lowStock, null),
    product.trackStock ? formatStock(onHand ?? 0, null).replace("\u2212", "-") : "",
    cost === undefined ? "" : formatDecimal(sen(cost), minorUnits),
    product.parentId ?? "",
    product.variantLabel ?? "",
  ];
}
