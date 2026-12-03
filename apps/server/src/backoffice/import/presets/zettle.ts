import { hasAll, type Preset } from "./preset";

/**
 * Zettle's product library file (Products, Import or export). Columns from
 * zettle.com/gb/help/articles/2399581. Variants are rows with option values; an empty price is
 * entered at checkout; VAT is a rate ("6").
 */
export const zettle: Preset = {
  id: "zettle",
  name: "Zettle",
  evidence: "docs",
  recognise: (keys) =>
    hasAll(keys, "name", "vat", "option 1 value") &&
    (keys.has("variant id") || keys.has("product id")),
  columns: [
    ["name", "name"],
    ["vat", "tax_rate"],
    ["option 1 value", "variant"],
    ["option 2 value", "variant"],
    ["option 3 value", "variant"],
    ["cost price", "cost"],
    ["in stock", "stock"],
    ["variant id", ""],
    ["product id", ""],
    ["custom unit", ""],
  ],
  options: { blankPriceIsOpen: true },
};
