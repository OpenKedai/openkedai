import { PRODUCT_COLUMNS } from "../product-csv";

/**
 * What a column of an import file can mean (the mapping step, ADR 0038). OpenKedai's own columns,
 * plus what other systems' files carry: option values of variants, the column that groups a
 * product's rows, tax given as a rate or as one yes/no column per tax, a yes/no "sold by weight"
 * column (ADR 0039: yes is by the kilogram), and cost and stock (ADR 0040).
 */
export const FIELDS = [
  "id",
  "name",
  "variant",
  "group",
  "category",
  "price",
  "open_price",
  "tax_code",
  "tax_rate",
  "tax_flag",
  "sku",
  "barcodes",
  "service_charge",
  "send_to_kitchen",
  "unit",
  "sold_by_weight",
  "tare",
  "scale_code",
  "active",
  "archived",
  "cost",
  "stock",
] as const;
export type Field = (typeof FIELDS)[number];

/** Fields more than one column may have: their cells are put together. */
export const MULTI_FIELDS: readonly Field[] = ["variant", "barcodes", "tax_flag"];
/**
 * Fields whose columns are listed apart (`later` in the preview): cost and stock, imported
 * since ADR 0040 through `SourceRow.later` as the product's cost and a stock count.
 */
export const LATER_FIELDS: readonly Field[] = ["cost", "stock"];

/** A mapping: for each column of the file, in order, its field or `""` to leave it out. */
export type Mapping = (Field | "")[];

/** A header as compared: lower case, without `*`, units in brackets, `_` or `-`. */
export function headerKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\*/g, "")
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/[_\-./:#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A yes/no column for one tax, its rate in the header: `Tax - "SST" (6%)`, `Tax - Sales (6%)`. */
const TAX_FLAG = /^(?:tax|cukai|税)\s*-\s*.+\((\d{1,2}(?:\.\d{1,4})?)\s*%\)\s*$/i;

/** The rate in basis points a tax flag column's header names, if it is one. */
export function taxFlagRate(header: string): number | undefined {
  const match = TAX_FLAG.exec(header.trim());
  if (!match) return undefined;
  const [whole = "0", fraction = ""] = (match[1] ?? "").split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0").slice(0, 2));
}

/**
 * Header words for each field, in English, Malay and Chinese, and as other systems name them.
 * Compared after `headerKey`. A word stands for one field only.
 */
const SYNONYMS: Record<Exclude<Field, "id" | "tax_flag">, readonly string[]> = {
  name: [
    "name",
    "product name",
    "item name",
    "product",
    "item",
    "title",
    "product title",
    "menu item",
    "nama",
    "nama produk",
    "nama item",
    "nama barang",
    "nama menu",
    "barang",
    "produk",
    "名称",
    "名字",
    "品名",
    "商品",
    "商品名",
    "商品名称",
    "产品",
    "产品名称",
    "菜名",
    "菜品",
    "菜品名称",
  ],
  variant: [
    "variant",
    "variation",
    "variation name",
    "variant name",
    "option",
    "option value",
    "option 1 value",
    "option 2 value",
    "option 3 value",
    "option1 value",
    "option2 value",
    "option3 value",
    "variant value",
    "variant value 1",
    "variant value 2",
    "variant value 3",
    "varian",
    "variasi",
    "pilihan",
    "规格",
    "款式",
    "变体",
  ],
  group: ["handle", "url handle", "parent sku", "parent product sku", "parent", "kumpulan produk"],
  category: [
    "category",
    "categories",
    "product category",
    "category name",
    "department",
    "group",
    "menu group",
    "collection",
    "kategori",
    "kumpulan",
    "jabatan",
    "类别",
    "分类",
    "类目",
    "种类",
    "商品分类",
    "菜单分类",
  ],
  price: [
    "price",
    "selling price",
    "unit price",
    "retail price",
    "regular price",
    "normal price",
    "default price",
    "sales price",
    "base price",
    "variant price",
    "tax inclusive price",
    "tax exclusive price",
    "harga",
    "harga jual",
    "harga jualan",
    "harga runcit",
    "harga seunit",
    "价格",
    "售价",
    "单价",
    "零售价",
    "销售价",
    "价钱",
  ],
  open_price: [
    "open price",
    "price at sale",
    "variable price",
    "price type",
    "harga terbuka",
    "售卖时定价",
    "开放价格",
    "时价",
  ],
  tax_code: ["tax code", "tax name", "tax", "kod cukai", "cukai", "税码", "税项", "税"],
  tax_rate: ["tax rate", "vat", "vat rate", "gst", "sst", "kadar cukai", "税率"],
  sku: [
    "sku",
    "item code",
    "product code",
    "code",
    "internal reference",
    "custom sku",
    "reference",
    "plu",
    "variant sku",
    "kod",
    "kod produk",
    "kod item",
    "kod barang",
    "nombor sku",
    "货号",
    "编号",
    "编码",
    "商品编号",
    "商品编码",
    "产品编号",
  ],
  barcodes: [
    "barcode",
    "barcodes",
    "variant barcode",
    "variant barcodes",
    "ean",
    "upc",
    "gtin",
    "ean13",
    "isbn",
    "kod bar",
    "kod bar produk",
    "条码",
    "条形码",
    "商品条码",
  ],
  service_charge: ["service charge", "caj perkhidmatan", "服务费"],
  send_to_kitchen: ["send to kitchen", "kitchen", "hantar ke dapur", "dapur", "送厨房", "厨房"],
  // Items sold by weight or length (ADR 0039). Never a shipping weight's columns ("Weight",
  // "Weight Unit", "Variant Grams"): those say what a parcel weighs, not how an item is sold.
  unit: [
    "unit",
    "sold by",
    "selling unit",
    "unit of measure",
    "unit of measurement",
    "uom",
    "unit jualan",
    "unit ukuran",
    "dijual mengikut",
    "单位",
    "计量单位",
    "销售单位",
  ],
  sold_by_weight: [
    "sold by weight",
    "by weight",
    "weighed item",
    "dijual ikut berat",
    "dijual mengikut berat",
    "ditimbang",
    "按重量出售",
    "按重量销售",
    "称重",
    "称重商品",
  ],
  tare: ["tare", "tare weight", "container weight", "tara", "berat bekas", "皮重", "容器重量"],
  scale_code: [
    "scale code",
    "scale plu",
    "scale item code",
    "kod penimbang",
    "kod timbang",
    "秤码",
    "电子秤码",
    "秤号",
  ],
  active: ["active", "enabled", "available", "aktif", "启用", "上架"],
  archived: ["archived", "diarkibkan", "已归档"],
  cost: [
    "cost",
    "cost price",
    "unit cost",
    "default cost",
    "supply price",
    "purchase price",
    "purchase cost",
    "cost per item",
    "default unit cost",
    "kos",
    "harga kos",
    "成本",
    "进价",
    "成本价",
  ],
  stock: [
    "stock",
    "quantity",
    "qty",
    "in stock",
    "inventory",
    "on hand",
    "inventory quantity",
    "current quantity",
    "stok",
    "kuantiti",
    "baki stok",
    "库存",
    "数量",
    "库存数量",
  ],
};

const BY_KEY = new Map<string, Field>();
for (const [field, words] of Object.entries(SYNONYMS) as [Field, readonly string[]][]) {
  for (const word of words) BY_KEY.set(headerKey(word), field);
}
for (const column of PRODUCT_COLUMNS) {
  // Columns only OpenKedai's own format has (variants, tracking) aren't mapped from other files.
  if (column !== "id" && (FIELDS as readonly string[]).includes(column)) {
    BY_KEY.set(headerKey(column), column as Field);
  }
}

/** Whether every named column is one of OpenKedai's own, with `name` among them. */
export function isOwnFormat(header: readonly string[]): boolean {
  const names = header.map((name) => name.trim().toLowerCase()).filter((name) => name !== "");
  return (
    names.includes("name") &&
    names.every((name) => (PRODUCT_COLUMNS as readonly string[]).includes(name))
  );
}

/**
 * A first mapping from the header alone. Each single field goes to the first column that names
 * it; `id` only in OpenKedai's own format (another system's ids mean nothing here).
 */
export function guessMapping(header: readonly string[]): Mapping {
  const own = isOwnFormat(header);
  const taken = new Set<Field>();
  return header.map((name) => {
    const field: Field | undefined =
      own && name.trim().toLowerCase() === "id"
        ? "id"
        : taxFlagRate(name) !== undefined
          ? "tax_flag"
          : BY_KEY.get(headerKey(name));
    if (!field) return "";
    if (!MULTI_FIELDS.includes(field)) {
      if (taken.has(field)) return "";
      taken.add(field);
    }
    return field;
  });
}
