import { headerKey } from "../fields";
import { hasAll, type Preset, type Table } from "./preset";

/**
 * WooCommerce's product CSV exporter (Products, Export). Columns from WooCommerce's own
 * sample_products.csv (plugins/woocommerce/sample-data). A variable product has a parent row
 * without a price; each variation is its own row, already named "Hoodie - Red", with the
 * parent's SKU or "id:44" in Parent and no category of its own.
 */
export const woocommerce: Preset = {
  id: "woocommerce",
  name: "WooCommerce",
  evidence: "sample",
  recognise: (keys) => hasAll(keys, "type", "sku", "name", "regular price", "parent"),
  columns: [
    ["name", "name"],
    ["regular price", "price"],
    ["sale price", ""],
    ["categories", "category"],
    ["stock", "stock"],
    ["published", ""],
    [/gtin|\bean\b|\bupc\b/i, "barcodes"],
    ["id", ""],
    ["type", ""],
    ["parent", ""],
    ["tax status", ""],
    ["tax class", ""],
    ["description", ""],
    ["short description", ""],
  ],
  options: {
    categoryPath: ">",
    categoryList: true,
  },
  prepare: (table) => withoutParents(table),
};

/** Leaves out variable products' parent rows; their variations take the parent's category. */
function withoutParents(table: Table): { table: Table; skipped: number } {
  const keys = table.header.map(headerKey);
  const at = (name: string) => keys.indexOf(name);
  const [type, id, sku, parent, categories] = ["type", "id", "sku", "parent", "categories"].map(at);
  if (type === undefined || type < 0) return { table, skipped: 0 };
  const parents = new Map<string, string>();
  const cell = (cells: string[], index: number | undefined) =>
    index === undefined || index < 0 ? "" : (cells[index] ?? "").trim();
  for (const record of table.records) {
    if (cell(record.cells, type).toLowerCase() !== "variable") continue;
    const category = cell(record.cells, categories);
    if (cell(record.cells, id)) parents.set(`id:${cell(record.cells, id)}`, category);
    if (cell(record.cells, sku)) parents.set(cell(record.cells, sku), category);
  }
  const records = table.records
    .filter((record) => cell(record.cells, type).toLowerCase() !== "variable")
    .map((record) => {
      if (categories === undefined || categories < 0 || cell(record.cells, categories)) {
        return record;
      }
      const category = parents.get(cell(record.cells, parent));
      if (!category) return record;
      const cells = [...record.cells];
      cells[categories] = category;
      return { ...record, cells };
    });
  return { table: { ...table, records }, skipped: table.records.length - records.length };
}
