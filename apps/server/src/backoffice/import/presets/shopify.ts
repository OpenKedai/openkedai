import { hasAll, type Preset } from "./preset";

/**
 * Shopify's products CSV (Products, Export), current and older headers. Current columns from
 * Shopify's own product_template.csv and help.shopify.com/en/manual/products/import-export/
 * using-csv; older ones ("Handle", "Variant Price") from the same page's earlier wording. Rows
 * of a product share its handle; extra rows may carry only images; "Default Title" means no
 * variant; barcodes may be prefixed ("ean:…") and separated by ";".
 */
export const shopify: Preset = {
  id: "shopify",
  name: "Shopify",
  evidence: "sample",
  recognise: (keys) =>
    hasAll(keys, "title", "url handle", "option1 value") ||
    hasAll(keys, "handle", "title", "variant price"),
  columns: [
    ["url handle", "group"],
    ["handle", "group"],
    ["title", "name"],
    ["option1 value", "variant"],
    ["option2 value", "variant"],
    ["option3 value", "variant"],
    ["sku", "sku"],
    ["variant sku", "sku"],
    ["barcodes", "barcodes"],
    ["variant barcodes", "barcodes"],
    ["variant barcode", "barcodes"],
    ["barcode", "barcodes"],
    ["price", "price"],
    ["variant price", "price"],
    ["cost per item", "cost"],
    ["inventory quantity", "stock"],
    ["variant inventory qty", "stock"],
    ["product category", "category"],
    ["status", "archived"],
    ["tax code", ""],
    ["variant tax code", ""],
    ["type", ""],
    ["description", ""],
  ],
  options: {
    categoryPath: ">",
    defaultVariants: ["default title"],
    words: { archived: { values: { archived: true, active: false, draft: false } } },
  },
};
