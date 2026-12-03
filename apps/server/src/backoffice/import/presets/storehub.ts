import { hasAll, type Preset } from "./preset";

/**
 * StoreHub BackOffice's product CSV (Products, Import CSV template; the export reads back in).
 * Columns from care.storehub.com/en/articles/5726807 (no template or export file was found to
 * check the exact spelling, so the price column is matched by any of its documented names).
 * Variants carry their parent's SKU in "Parent Product SKU"; "Variable" price type is set at the
 * sale; "Tax Name" is the shop's own tax name (used only when it is one of OpenKedai's codes);
 * "Do Not Print Kitchen Docket" keeps an item off the kitchen printer. "Unit" (and the "Unit" price
 * type) is left out: the field list doesn't say what its cells hold (ADR 0039).
 */
export const storehub: Preset = {
  id: "storehub",
  name: "StoreHub",
  evidence: "docs",
  recognise: (keys) =>
    hasAll(keys, "sku", "product name", "price type") &&
    (keys.has("parent product sku") || keys.has("tax name")),
  columns: [
    ["parent product sku", "group"],
    ["product name", "name"],
    ["price type", "open_price"],
    [/^tax[- ](in|ex)clusive price$/i, "price"],
    ["price", "price"],
    ["min price", ""],
    ["max price", ""],
    ["cost", "cost"],
    ["variant value 1", "variant"],
    ["variant value 2", "variant"],
    ["variant value 3", "variant"],
    ["quantity", "stock"],
    [/_quantity$/i, "stock"],
    ["tax name", "tax_code"],
    ["kitchen printer", "send_to_kitchen"],
    ["product tags", ""],
    ["classification code", ""],
    ["unit", ""],
  ],
  options: {
    words: {
      open_price: { values: { variable: true, fixed: false, unit: false } },
      send_to_kitchen: { values: { "do not print kitchen docket": false }, otherwise: true },
    },
  },
};
