import { hasAll, type Preset } from "./preset";

/**
 * Lightspeed Retail X-Series (formerly Vend) products CSV (Catalog, Products, Export). Columns
 * from an export file seen (Vend, 2012) and x-series-support.lightspeedhq.com (handle,
 * variant_option_*, retail_price; the site refused to be read directly). Rows of a product share
 * its handle; parts of a composite add rows with only composite_* cells.
 */
export const lightspeedX: Preset = {
  id: "lightspeed-x",
  name: "Lightspeed Retail (X-Series, Vend)",
  evidence: "sample",
  recognise: (keys) => hasAll(keys, "handle", "sku", "retail price", "variant option one name"),
  columns: [
    ["handle", "group"],
    ["name", "name"],
    ["variant option one value", "variant"],
    ["variant option two value", "variant"],
    ["variant option three value", "variant"],
    ["retail price", "price"],
    ["supply price", "cost"],
    ["tax name", "tax_code"],
    ["active", "active"],
    ["product category", "category"],
    ["type", "category"],
    [/^inventory_/i, "stock"],
    ["id", ""],
    ["description", ""],
    ["tags", ""],
  ],
};
