import { type CountryPack, formatDecimal, sen } from "@openkedai/core";
import { csv } from "./csv";
import { PRODUCT_COLUMNS, type ProductState } from "./product-csv";
import { measureCells } from "./product-csv-measure";
import { stockCells } from "./product-csv-stock";

/**
 * The outlet's active products as a CSV in the import's columns (ADR 0038), so a file exported,
 * edited and imported again changes only what was edited. Barcodes are joined with `|`. Stock
 * is on hand (ADR 0040), so importing it again counts nothing new; costs are the hub's.
 */
export function exportProductsCsv(
  products: readonly (ProductState & { sortOrder?: number })[],
  categories: readonly { id: string; name: string }[],
  pack: CountryPack,
  stock: { onHand?: ReadonlyMap<string, number>; costs?: ReadonlyMap<string, number> } = {},
): string {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const yes = (value: boolean) => (value ? "yes" : "no");
  return csv(
    PRODUCT_COLUMNS,
    products.map((product) => [
      product.id,
      product.name,
      product.categoryId ? (names.get(product.categoryId) ?? "") : "",
      formatDecimal(sen(product.price), pack.currency.minorUnits),
      product.taxCode,
      product.sku ?? "",
      product.barcodes.join("|"),
      yes(product.openPrice),
      yes(product.serviceCharge),
      yes(product.sendToKitchen),
      ...measureCells(product),
      ...stockCells(
        product,
        stock.onHand?.get(product.id),
        stock.costs?.get(product.id),
        pack.currency.minorUnits,
      ),
    ]),
  );
}
