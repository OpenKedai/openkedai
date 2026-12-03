import { hasAll, type Preset } from "./preset";

/**
 * Lightspeed Retail R-Series item exports (Inventory, Item search, Export). Columns from
 * retail-support.lightspeedhq.com (Custom SKU, Manufact. SKU, Default Cost) and export files
 * seen ("System ID","UPC","EAN","Custom SKU","Manufact. SKU","Item","Qty.","Price",…).
 */
export const lightspeedR: Preset = {
  id: "lightspeed-r",
  name: "Lightspeed Retail (R-Series)",
  evidence: "sample",
  recognise: (keys) => hasAll(keys, "system id", "custom sku", "manufact sku"),
  columns: [
    ["item", "name"],
    ["description", "name"],
    ["upc", "barcodes"],
    ["ean", "barcodes"],
    ["custom sku", "sku"],
    ["manufact sku", ""],
    ["system id", ""],
    ["price", "price"],
    ["default price", "price"],
    ["default cost", "cost"],
    ["qty", "stock"],
    ["category", "category"],
    // A yes/no "taxable" flag and a tax class: neither is a Malaysian tax code.
    ["tax", ""],
    ["tax class", ""],
  ],
};
