import { hasAll, type Preset } from "./preset";

/**
 * Odoo's product import template (Inventory or Sales, Products, Import), whose labels an export
 * of the same fields has too. Columns from Odoo's own product_template.xls; Odoo writes
 * categories as paths ("All / Drinks").
 */
export const odoo: Preset = {
  id: "odoo",
  name: "Odoo",
  evidence: "sample",
  recognise: (keys) => hasAll(keys, "name", "internal reference", "sales price"),
  columns: [
    ["name", "name"],
    ["internal reference", "sku"],
    ["sales price", "price"],
    ["cost", "cost"],
    ["product category", "category"],
    ["quantity on hand", "stock"],
    ["external id", ""],
    ["id", ""],
    ["sales description", ""],
  ],
  options: { categoryPath: "/" },
};
