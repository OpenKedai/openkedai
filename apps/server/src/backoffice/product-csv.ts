import { normalizeCode, parseMoney, SKU_MAX_LENGTH, skuKey } from "@openkedai/core";
import { MAX_CATALOG_BARCODES } from "@openkedai/sync";
import { MEASURE_COLUMNS, readMeasure } from "./product-csv-measure";
import { type CsvRecord, cellText, parseCsv, type Separator } from "./product-csv-parse";
import { checkAcrossRows } from "./product-csv-rows";
import { readStock, resolveParents, STOCK_COLUMNS } from "./product-csv-stock";
import type {
  ImportContext,
  ImportPlan,
  ImportRow,
  ProductState,
  RowError,
  RowValues,
  SourceRow,
} from "./product-csv-types";

export type * from "./product-csv-types";

/**
 * The product import (ADR 0038): what each row of a CSV file would do to the menu, checked
 * before anything is saved. Pure: the route gives it the catalog and saves the plan.
 */

export const PRODUCT_COLUMNS = [
  "id",
  "name",
  "category",
  "price",
  "tax_code",
  "sku",
  "barcodes",
  "open_price",
  "service_charge",
  "send_to_kitchen",
  ...MEASURE_COLUMNS,
  ...STOCK_COLUMNS,
] as const;
export type ProductColumn = (typeof PRODUCT_COLUMNS)[number];

/**
 * Data rows in one file, products an outlet may have (the catalog sync's cap), barcodes on one
 * product (as the product form) and barcode rows an outlet may have, removed ones included (the
 * catalog sync carries them all, up to its cap).
 */
export const IMPORT_LIMITS = {
  rows: 10_000,
  products: 10_000,
  barcodesPerProduct: 20,
  barcodes: MAX_CATALOG_BARCODES,
} as const;

const BOOLEANS: Record<string, boolean> = {
  yes: true,
  y: true,
  true: true,
  "1": true,
  no: false,
  n: false,
  false: false,
  "0": false,
};
/** A number Excel turned a long barcode into, which lost its digits. */
const SCIENTIFIC = /^\d(\.\d+)?E\+\d+$/i;

/**
 * Plans an import of a file in OpenKedai's own columns. A row updates the product with its `id`,
 * else the one with its `sku`, else creates one. On an update an empty cell (or a missing column)
 * keeps the stored value; on a create it takes the outlet's default. Unknown categories are
 * created. Other systems' files are mapped to these columns first (`import/plan-file.ts`).
 */
export function planImport(text: string, context: ImportContext): ImportPlan {
  const plan = emptyPlan();
  // The back office decodes the file as UTF-8; a replacement character means it wasn't.
  if (text.includes("\uFFFD"))
    return { ...plan, fileErrors: [{ key: "office.import.error.encoding" }] };
  const parsed = parseCsv(text);
  if ("key" in parsed) return { ...plan, fileErrors: [parsed] };
  return planOwnFormat(parsed, context);
}

/** Plans a file already split into a header and rows, in OpenKedai's own columns only. */
export function planOwnFormat(
  parsed: { header: string[]; records: CsvRecord[]; separator?: Separator },
  context: ImportContext,
): ImportPlan {
  const plan = emptyPlan();
  const columns = parsed.header.map((name) => name.toLowerCase());
  for (const [index, name] of columns.entries()) {
    // Excel leaves unnamed, empty columns at the end of a sheet: nothing is lost skipping them.
    const empty = parsed.records.every((record) => (record.cells[index] ?? "").trim() === "");
    if (name === "" && empty) continue;
    if (!PRODUCT_COLUMNS.includes(name as ProductColumn)) {
      plan.fileErrors.push({ key: "office.import.error.column", params: { column: name } });
    } else if (columns.indexOf(name) !== index) {
      plan.fileErrors.push({ key: "office.import.error.columnTwice", params: { column: name } });
    }
  }
  if (!columns.includes("name")) {
    plan.fileErrors.push({ key: "office.import.error.column", params: { column: "name" } });
  }
  if (parsed.records.length > IMPORT_LIMITS.rows) {
    plan.fileErrors.push({
      key: "office.import.error.tooMany",
      params: { max: IMPORT_LIMITS.rows },
    });
  }
  if (plan.fileErrors.length > 0) return plan;
  const rows = parsed.records.map((record) => {
    const cells: SourceRow["cells"] = {};
    for (const column of PRODUCT_COLUMNS) {
      const index = columns.indexOf(column);
      if (index >= 0) cells[column] = cellText(record.cells[index]);
    }
    return { line: record.line, cells };
  });
  return planRows(rows, context, { decimalComma: parsed.separator === ";" });
}

export function emptyPlan(): ImportPlan {
  return {
    fileErrors: [],
    rows: [],
    summary: {
      create: 0,
      update: 0,
      unchanged: 0,
      error: 0,
      newCategories: [],
      stock: 0,
      cost: 0,
    },
  };
}

/**
 * Plans rows already read from a file. `decimalComma`: the file separates cells with `;` (or
 * tabs), so a comma in a price is its decimal mark ("12,90").
 */
export function planRows(
  source: readonly SourceRow[],
  context: ImportContext,
  options: { decimalComma: boolean },
): ImportPlan {
  const plan = emptyPlan();
  const byId = new Map(context.products.map((product) => [product.id, product]));
  const bySku = new Map<string, ProductState[]>();
  for (const product of context.products) {
    if (!product.sku) continue;
    const key = skuKey(product.sku);
    bySku.set(key, [...(bySku.get(key) ?? []), product]);
  }
  const categories = new Map(context.categories.map((c) => [c.name.trim().toLowerCase(), c]));
  const categoryNames = new Map(context.categories.map((c) => [c.id, c.name]));
  const newCategories = new Map<string, string>();

  const rows = source.map((record) => {
    const cell = (column: ProductColumn) => record.cells[column];
    const errors: RowError[] = [];
    const error = (column: string, key: string, params?: RowError["params"]) =>
      errors.push({ column, key: `office.import.error.${key}`, ...(params && { params }) });

    // Which product the row is about.
    const id = cell("id") || undefined;
    const skuText = cell("sku") ?? "";
    if (skuText.length > SKU_MAX_LENGTH) error("sku", "sku", { max: SKU_MAX_LENGTH });
    let sku = skuText === "" || skuText.length > SKU_MAX_LENGTH ? undefined : skuText;
    let stored: ProductState | undefined;
    if (id !== undefined) {
      stored = byId.get(id);
      if (!stored) error("id", "id", { id });
      else if (sku !== undefined) sku = excelZeros(sku, stored.sku ? [stored.sku] : []);
    } else if (sku !== undefined) {
      const matches = bySku.get(skuKey(sku)) ?? [];
      if (matches.length > 1) error("sku", "skuAmbiguous", { sku, count: matches.length });
      stored = matches.length === 1 ? matches[0] : undefined;
    }
    const keep = <T>(value: T | undefined, fallback: T) => value ?? fallback;

    const name = cell("name") ?? "";
    if (name === "" || name.length > 100) error("name", "name", { max: 100 });

    const flag = (column: "open_price" | "service_charge" | "send_to_kitchen" | "track_stock") => {
      const text = cell(column) ?? "";
      if (text === "") return undefined;
      const value = BOOLEANS[text.toLowerCase()];
      if (value === undefined) error(column, "boolean", { value: text });
      return value;
    };
    const openPrice = keep(flag("open_price"), stored?.openPrice ?? false);
    const serviceCharge = keep(
      flag("service_charge"),
      stored?.serviceCharge ?? context.defaults.serviceCharge,
    );
    const sendToKitchen = keep(
      flag("send_to_kitchen"),
      stored?.sendToKitchen ?? context.defaults.sendToKitchen,
    );

    const priceText = cell("price") ?? "";
    let price: number | null = stored?.price ?? (openPrice ? 0 : null);
    if (priceText !== "") {
      // Where `;` separates cells, a comma is the decimal mark ("12,90"). Elsewhere core's
      // `parseMoney` takes a comma only as a thousands separator: "12,90" is refused, never 1290.
      const decimal = options.decimalComma
        ? priceText.replace(/^(\d+),(\d+)$/, "$1.$2")
        : priceText;
      const money = parseMoney(decimal, context.pack.currency.minorUnits);
      price = money !== null && money >= 0 && Number.isSafeInteger(money) ? money : null;
      if (price === null) error("price", "price", { value: priceText });
    } else if (price === null) error("price", "price", { value: "" });

    const taxText = cell("tax_code") ?? "";
    const taxCode =
      taxText === ""
        ? (stored?.taxCode ?? context.defaults.taxCode)
        : context.pack.taxCodes.find((code) => code.code.toLowerCase() === taxText.toLowerCase())
            ?.code;
    if (taxCode === undefined) error("tax_code", "taxCode", { code: taxText });

    const categoryText = (cell("category") ?? "").trim();
    let categoryId = stored?.categoryId ?? null;
    let category = categoryId ? (categoryNames.get(categoryId) ?? null) : null;
    if (categoryText !== "") {
      const key = categoryText.toLowerCase();
      const existing = categories.get(key);
      if (existing) {
        categoryId = existing.id;
        category = existing.name;
      } else if (categoryText.length > 100) {
        error("category", "category", { max: 100 });
      } else {
        if (!newCategories.has(key)) newCategories.set(key, categoryText);
        categoryId = `new:${key}`;
        category = newCategories.get(key) as string;
      }
    }

    const barcodesText = cell("barcodes") ?? "";
    const barcodes: string[] = [];
    for (const raw of barcodesText.split(/[|;\s]+/).filter(Boolean)) {
      if (SCIENTIFIC.test(raw)) {
        error("barcodes", "excel", { code: raw });
        continue;
      }
      const code = normalizeCode(excelZeros(raw, stored?.barcodes ?? []));
      if (!code.ok) error("barcodes", "barcode", { code: raw, reason: code.reason });
      else if (!barcodes.includes(code.code)) barcodes.push(code.code);
    }
    if (barcodes.length > IMPORT_LIMITS.barcodesPerProduct) {
      error("barcodes", "barcodeCount", { max: IMPORT_LIMITS.barcodesPerProduct });
    }

    const measure = readMeasure(cell, stored, error);
    if (measure.unit && openPrice) error("unit", "measuredOpenPrice");
    const { parentText, stock, cost, ...stockFields } = readStock(
      cell,
      {
        stored,
        later: record.later,
        unit: measure.unit,
        flag,
        decimalComma: options.decimalComma,
        context,
      },
      error,
    );

    const values: RowValues = {
      ...measure,
      ...stockFields,
      name,
      category,
      price,
      taxCode: taxCode ?? taxText,
      sku: sku ?? stored?.sku ?? null,
      barcodes: barcodesText === "" ? (stored?.barcodes ?? []) : barcodes.sort(),
      openPrice,
      serviceCharge,
      sendToKitchen,
    };
    const planned = { record, stored, categoryId, rewritesCodes: barcodesText !== "", values };
    return { ...planned, errors, parentText, stock, cost };
  });

  checkAcrossRows(rows, context);
  resolveParents(rows, context);

  for (const row of rows) {
    const { stored, values, errors } = row;
    const action: ImportRow["action"] =
      errors.length > 0
        ? "error"
        : !stored
          ? "create"
          : same(stored, values, row.categoryId)
            ? "unchanged"
            : "update";
    plan.summary[action] += 1;
    const extras =
      action === "error"
        ? {}
        : {
            ...(row.stock && { stock: row.stock }),
            ...(row.cost !== undefined && { cost: row.cost }),
          };
    if (extras.stock) plan.summary.stock += 1;
    if (extras.cost !== undefined) plan.summary.cost += 1;
    plan.rows.push({
      line: row.record.line,
      action,
      ...(stored && { productId: stored.id }),
      values,
      errors,
      ...(row.record.notes?.length && { notes: row.record.notes }),
      ...(row.record.later && { later: row.record.later }),
      ...extras,
    });
  }
  const used = new Set(rows.filter((row) => row.errors.length === 0).map((row) => row.categoryId));
  plan.summary.newCategories = [...newCategories]
    .filter(([key]) => used.has(`new:${key}`))
    .map(([, name]) => name);
  const total = context.products.length + context.archivedCount + plan.summary.create;
  if (total > IMPORT_LIMITS.products) {
    plan.fileErrors.push({
      key: "office.import.error.tooMany",
      params: { max: IMPORT_LIMITS.products },
    });
  }
  // Codes no product has yet each add a row (a removed code's row may be reused; counted anyway).
  const held = new Set(context.products.flatMap((product) => product.barcodes));
  const added = new Set(
    rows
      .filter((row) => row.errors.length === 0)
      .flatMap((row) => row.values.barcodes)
      .filter((code) => !held.has(code)),
  );
  if (context.barcodeRows + added.size > IMPORT_LIMITS.barcodes) {
    plan.fileErrors.push({
      key: "office.import.error.tooManyBarcodes",
      params: { max: IMPORT_LIMITS.barcodes },
    });
  }
  return plan;
}

/**
 * A product's own code (a barcode or SKU) as exported, when Excel saved it as a number and dropped its leading
 * zeros (0036000291452 comes back as 36000291452). Only a code the product already has is given
 * back, so a shop's own short number is never changed.
 */
function excelZeros(raw: string, own: readonly string[]): string {
  if (!/^\d{1,12}$/.test(raw)) return raw;
  return own.find((code) => /^0+\d+$/.test(code) && code.replace(/^0+/, "") === raw) ?? raw;
}

function same(stored: ProductState, values: RowValues, categoryId: string | null): boolean {
  return (
    stored.name === values.name &&
    stored.price === values.price &&
    stored.taxCode === values.taxCode &&
    stored.categoryId === categoryId &&
    stored.sku === values.sku &&
    stored.openPrice === values.openPrice &&
    stored.serviceCharge === values.serviceCharge &&
    stored.sendToKitchen === values.sendToKitchen &&
    (stored.unit ?? null) === values.unit &&
    (stored.tare ?? 0) === values.tare &&
    (stored.scaleCode ?? null) === values.scaleCode &&
    (stored.trackStock ?? false) === values.trackStock &&
    (stored.lowStock ?? null) === values.lowStock &&
    (stored.parentId ?? null) === values.parentId &&
    (stored.variantLabel ?? null) === values.variantLabel &&
    [...stored.barcodes].sort().join("|") === values.barcodes.join("|")
  );
}
