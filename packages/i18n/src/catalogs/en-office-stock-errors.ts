/**
 * English messages for the rows of a stock take file (ADR 0040), spread into `enOfficeRetail`.
 * The stock pages' own words are Part C's (`en-office-stock.ts`).
 */
export const enOfficeStockErrors = {
  "office.stock.error.noProduct": "No item has this id, SKU or barcode.",
  "office.stock.error.ambiguous": "{count} items have this SKU or barcode: give the id instead.",
  "office.stock.error.counted":
    "\"{value}\" isn't a count: a number of zero or more in the item's unit, like 12 or 0.500.",
  "office.stock.error.duplicate": "Line {line} counts the same item.",
  "office.stock.error.untracked": "{product} doesn't track stock: switch it on first.",
  "office.stock.error.variantParent": "{product} has variants: count each variant instead.",
} as const;
