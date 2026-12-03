import { hasAll, type Preset } from "./preset";

/**
 * iREAP POS's product master data file (`;`-separated). Columns from iREAP's own template,
 * ireappos-lite-masterdata.csv, linked from ireappos.com/en/how-to-ireappos-pro/
 * import-masterdata-product.php. The item's name is "Description"; Tax is a rate.
 * "UnitOfMeasure" is a unit name for stock ("pcs"), not a sold-by-weight unit: left out.
 */
export const ireap: Preset = {
  id: "ireap",
  name: "iREAP POS",
  evidence: "sample",
  recognise: (keys) => hasAll(keys, "itemcode", "description", "normalprice"),
  columns: [
    ["description", "name"],
    ["itemcode", "sku"],
    ["category", "category"],
    ["normalprice", "price"],
    ["cost", "cost"],
    ["tax", "tax_rate"],
    ["unitofmeasure", ""],
  ],
};
