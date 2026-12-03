import { hasAll, type Preset } from "./preset";

/**
 * EasyStore's products CSV (Products, Import products, CSV template; the export has the same
 * columns). Columns from support.easystore.co/en/article/add-products-in-bulk-tfvvub. Rows of
 * a product share its Handle; Collection1 is the first collection; Yes/No flags.
 */
export const easystore: Preset = {
  id: "easystore",
  name: "EasyStore",
  evidence: "docs",
  recognise: (keys) => hasAll(keys, "handle", "title", "collection1", "option1 value"),
  columns: [
    ["handle", "group"],
    ["title", "name"],
    ["collection1", "category"],
    ["option1 value", "variant"],
    ["option2 value", "variant"],
    ["option3 value", "variant"],
    ["cost price", "cost"],
    ["inventory", "stock"],
    ["enabled", "active"],
    ["taxable", ""],
    ["description", ""],
  ],
};
