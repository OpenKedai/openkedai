import { hasAll, type Preset } from "./preset";

/**
 * Loyverse's items export (Back Office, Items, Export), which its import reads back. Columns
 * from help.loyverse.com/help/importing-and-exporting and exports seen as files. Variants are
 * rows sharing a Handle; an empty price is set at the sale; one Y/N column per tax and per
 * modifier; per-store price and stock columns ("Price [Store]"). "Sold by weight" Y/N: Y sells
 * the item per kilogram (ADR 0039; the file names no unit, and the scale works in kilograms).
 */
export const loyverse: Preset = {
  id: "loyverse",
  name: "Loyverse",
  evidence: "sample",
  recognise: (keys) => hasAll(keys, "handle", "sku", "name", "sold by weight", "option 1 value"),
  columns: [
    ["handle", "group"],
    ["name", "name"],
    ["option 1 value", "variant"],
    ["option 2 value", "variant"],
    ["option 3 value", "variant"],
    ["default price", "price"],
    // "Price [Store]": the first store's price, when there is no default price.
    [/^price\s*\[/i, "price"],
    ["cost", "cost"],
    [/^in stock\s*\[/i, "stock"],
    ["barcode", "barcodes"],
    ["sku", "sku"],
    ["category", "category"],
    ["sold by weight", "sold_by_weight"],
    ["description", ""],
    ["purchase cost", ""],
    [/^modifier\s*-/i, ""],
  ],
  options: { blankPriceIsOpen: true },
};
