import { normalizeCode } from "@openkedai/core";

type Searchable = {
  name: string;
  sku: string | null;
  barcodes: readonly string[];
  scaleCode?: number | null;
};

/** Lower case without accents, so "kopi" finds "Kopí" and "CAFÉ" finds "cafe". */
function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * The menu page's search: every word of the query somewhere in the name, or the query inside the
 * SKU (any case) or a barcode. A whole barcode typed or scanned as the till would read it also
 * matches its stored form, so a 12-digit UPC-A finds the 13 digits the hub keeps. A number is
 * also an item's scale code (ADR 0039), matched whole: "101" finds code 101, not 1010.
 */
export function filterProducts<T extends Searchable>(products: readonly T[], query: string): T[] {
  const text = query.trim();
  if (!text) return [...products];
  const words = fold(text).split(/\s+/);
  const upper = text.toUpperCase();
  const compact = text.replace(/\s+/g, "");
  const normalized = normalizeCode(text);
  const code = normalized.ok ? normalized.code : undefined;
  const scaleCode = /^\d{1,6}$/.test(text) ? Number(text) : undefined;
  return products.filter(
    (product) =>
      words.every((word) => fold(product.name).includes(word)) ||
      product.sku?.toUpperCase().includes(upper) ||
      product.barcodes.some((barcode) => barcode === code || barcode.includes(compact)) ||
      (scaleCode !== undefined && product.scaleCode === scaleCode),
  );
}

/** SKUs (upper case, as the hub lists them) that more than one item has. */
export function hasDuplicateSku(sku: string | null, duplicates: ReadonlySet<string>): boolean {
  return sku !== null && duplicates.has(sku.toUpperCase());
}

/** Whether another active item has the same scale code (the menu answer lists them). */
export function hasDuplicateScaleCode(
  scaleCode: number | null | undefined,
  duplicates: ReadonlySet<number>,
): boolean {
  return scaleCode != null && duplicates.has(scaleCode);
}
