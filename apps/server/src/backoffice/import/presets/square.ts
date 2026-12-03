import { hasAll, type Preset } from "./preset";

/**
 * Square's item library spreadsheet (Items, Actions, Export library), which its import reads
 * back. Columns from squareup.com/help/us/en/article/5153 and 8211 and a template file seen.
 * One row per variation under its item name; "Variable" price is set at the sale; categories may
 * be a list with ">" between levels; one Y/N column per tax ("Tax - Sales (6%)"). "Unit and
 * Precision" is left out: no file seen had a value in it to say how it is written (ADR 0039).
 */
export const square: Preset = {
  id: "square",
  name: "Square",
  evidence: "sample",
  recognise: (keys) => hasAll(keys, "token", "item name", "variation name"),
  columns: [
    ["item name", "name"],
    ["variation name", "variant"],
    ["categories", "category"],
    ["category", "category"],
    ["reporting category", ""],
    ["gtin", "barcodes"],
    ["default unit cost", "cost"],
    [/^current quantity\b/i, "stock"],
    [/^new quantity\b/i, ""],
    ["archived", "archived"],
    ["description", ""],
    ["token", ""],
    ["reference handle", ""],
    [/^modifier set\b/i, ""],
    ["unit and precision", ""],
  ],
  options: { categoryPath: ">", categoryList: true, defaultVariants: ["regular"] },
};
