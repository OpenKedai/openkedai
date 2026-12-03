import { skuKey } from "@openkedai/core";
import type { ImportContext, ProductState, RowError, RowValues } from "./product-csv";

/** A row of the import as planned, before its action is decided (`product-csv.ts`). */
export type PlannedRow = {
  record: { line: number };
  stored: ProductState | undefined;
  categoryId: string | null;
  rewritesCodes: boolean;
  values: RowValues;
  errors: RowError[];
};

/**
 * Rules between rows: two rows about one product, one SKU or barcode on two products, or a
 * code another product keeps (one this file doesn't give new codes).
 */
export function checkAcrossRows(rows: PlannedRow[], context: ImportContext): void {
  const error = (row: PlannedRow, column: string, key: string, params: RowError["params"]) =>
    row.errors.push({ column, key: `office.import.error.${key}`, params });

  const byProduct = new Map<string, PlannedRow>();
  for (const row of rows) {
    if (!row.stored) continue;
    const other = byProduct.get(row.stored.id);
    if (other) {
      error(row, "id", "duplicateRow", { line: other.record.line });
      if (!other.errors.some((e) => e.key.endsWith("duplicateRow"))) {
        error(other, "id", "duplicateRow", { line: row.record.line });
      }
    } else byProduct.set(row.stored.id, row);
  }

  // Who holds each SKU and code once the file is saved.
  const rewritten = new Set(rows.filter((row) => row.stored).map((row) => row.stored?.id));
  const skuHolders = new Map<string, { productId: string; name: string }>();
  const codeHolders = new Map<string, { productId: string; name: string }>();
  for (const product of context.products) {
    if (rewritten.has(product.id)) continue;
    if (product.sku)
      skuHolders.set(skuKey(product.sku), { productId: product.id, name: product.name });
  }
  const codesRewritten = new Set(
    rows.filter((row) => row.stored && row.rewritesCodes).map((row) => row.stored?.id),
  );
  for (const product of context.products) {
    if (codesRewritten.has(product.id)) continue;
    for (const code of product.barcodes)
      codeHolders.set(code, { productId: product.id, name: product.name });
  }
  // Scale codes (ADR 0039), held like SKUs: by products the file doesn't rewrite, then by rows.
  const scaleHolders = new Map<number, string>();
  for (const product of context.products) {
    if (!rewritten.has(product.id) && product.scaleCode) {
      scaleHolders.set(product.scaleCode, product.name);
    }
  }
  const skuLines = new Map<string, number>();
  const codeLines = new Map<string, number>();
  for (const row of rows) {
    const self = row.stored?.id ?? `line:${row.record.line}`;
    if (row.values.sku && !row.errors.some((e) => e.column === "sku")) {
      const key = skuKey(row.values.sku);
      const holder = skuHolders.get(key);
      const line = skuLines.get(key);
      if (holder && holder.productId !== self) {
        error(row, "sku", "skuTaken", { sku: row.values.sku, product: holder.name });
      } else if (line !== undefined) {
        error(row, "sku", "skuRepeated", { sku: row.values.sku, line });
      } else skuLines.set(key, row.record.line);
    }
    const scaleCode = row.values.scaleCode;
    if (scaleCode !== null && !row.errors.some((e) => e.column === "scale_code")) {
      const holder = scaleHolders.get(scaleCode);
      if (holder !== undefined) {
        error(row, "scale_code", "scaleCodeTaken", { code: scaleCode, product: holder });
      } else scaleHolders.set(scaleCode, row.values.name);
    }
    for (const code of row.values.barcodes) {
      const holder = codeHolders.get(code);
      const line = codeLines.get(code);
      if (holder && holder.productId !== self) {
        error(row, "barcodes", "barcodeTaken", { code, product: holder.name });
      } else if (line !== undefined) {
        error(row, "barcodes", "barcodeRepeated", { code, line });
      } else codeLines.set(code, row.record.line);
    }
  }
}
