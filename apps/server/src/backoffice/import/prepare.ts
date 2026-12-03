import type { CountryPack } from "@openkedai/core";
import type { ProductColumn } from "../product-csv";
import { cellText, type FileError } from "../product-csv-parse";
import type { RowError, SourceRow } from "../product-csv-types";
import { FIELDS, type Field, type Mapping, MULTI_FIELDS, taxFlagRate } from "./fields";
import type { Preset, Table } from "./presets/preset";
import { looseMoney, looseMoneyValue, looseRate, looseUnit, taxCodeFor } from "./values";

/**
 * Another system's rows as OpenKedai's columns (ADR 0038, product import), by the owner's
 * mapping and the preset's rules: a product's rows grouped and filled in from its first row,
 * variants named "Item (Option)", archived items and picture-only rows left out, yes/no words,
 * prices with a currency, category paths, and tax taken only where it maps without guessing.
 * Pure: the planner (`product-csv.ts`) checks the result like any import.
 */

export type FileNote = { key: string; params?: Record<string, string | number> };
export type Prepared =
  | { rows: SourceRow[]; mapped: Set<ProductColumn>; notes: FileNote[] }
  | { fileErrors: FileError[] };

/** Fields a product's later rows take from its first when their cell is empty. */
const SHARED: readonly Field[] = [
  "name",
  "category",
  "tax_code",
  "tax_rate",
  "tax_flag",
  "open_price",
  "service_charge",
  "send_to_kitchen",
  "unit",
  "sold_by_weight",
  "tare",
  "active",
  "archived",
];
/** A later row with none of these is only pictures or details of the product above. */
const OWN: readonly Field[] = ["price", "sku", "barcodes", "variant", "cost", "stock"];
const YES = new Set(["yes", "y", "true", "1", "ya", "是", "on"]);
const NO = new Set(["no", "n", "false", "0", "tidak", "否", "off"]);
const BOOLEAN_FIELDS: readonly Field[] = [
  "open_price",
  "service_charge",
  "send_to_kitchen",
  "sold_by_weight",
  "active",
  "archived",
];
const BARCODE_PREFIX = /\b(?:ean13|ean8|ean|upca|upce|upc|gtin|isbn|custom)\s*:\s*/gi;

type Raw = { line: number; text: Partial<Record<Field, string>>; rates: number[] | undefined };

export function prepareRows(
  source: Table,
  mapping: Mapping,
  preset: Preset | undefined,
  context: { pack: CountryPack; defaultTaxCode: string; decimalComma: boolean },
): Prepared {
  const columns = new Map<Field, number[]>();
  for (const [index, field] of mapping.entries()) {
    if (field) columns.set(field, [...(columns.get(field) ?? []), index]);
  }
  const fileErrors: FileError[] = [];
  for (const [field, indexes] of columns) {
    if (!MULTI_FIELDS.includes(field) && indexes.length > 1) {
      const column = source.header[indexes[1] as number] ?? "";
      fileErrors.push({ key: "office.import.error.columnTwice", params: { column } });
    }
  }
  if (!columns.has("name")) fileErrors.push({ key: "office.import.error.noName" });
  if (fileErrors.length > 0) return { fileErrors };

  const notes: FileNote[] = [];
  const count = (key: string, n: number, params: FileNote["params"] = {}) => {
    if (n > 0) notes.push({ key: `office.import.note.${key}`, params: { count: n, ...params } });
  };
  const { table, skipped } = preset?.prepare
    ? preset.prepare(source)
    : { table: source, skipped: 0 };
  let parents = skipped;
  const options = preset?.options ?? {};

  const raws: Raw[] = table.records.map((record) => {
    const text: Raw["text"] = {};
    let rates: number[] | undefined;
    for (const field of FIELDS) {
      const indexes = columns.get(field);
      if (!indexes) continue;
      const cells = indexes.map((index) => cellText(record.cells[index]));
      if (field === "tax_flag") {
        rates = indexes
          .filter((_, i) => YES.has((cells[i] ?? "").toLowerCase()))
          .map((index) => taxFlagRate(table.header[index] ?? "") ?? -1);
      } else if (field === "variant") {
        const defaults = options.defaultVariants ?? [];
        text.variant = cells
          .filter((cell) => cell !== "" && !defaults.includes(cell.toLowerCase()))
          .join(", ");
      } else if (field === "barcodes") {
        text.barcodes = cells.map((cell) => cell.replace(BARCODE_PREFIX, "")).join("|");
      } else text[field] = cells[0] ?? "";
    }
    return { line: record.line, text, rates };
  });

  // A product's rows: by the grouping column (or the SKU it names), else by name when the file
  // has option values (a row with no name continues the product above), else one row each.
  const groups = new Map<string, Raw[]>();
  const keyOf = new Map<Raw, string>();
  let last = "";
  for (const raw of raws) {
    const { group, sku, name, variant } = raw.text;
    let key = `line:${raw.line}`;
    if (columns.has("group")) key = group || sku ? `group:${group || sku}` : key;
    else if (columns.has("variant")) key = name ? `name:${name}` : variant && last ? last : key;
    last = key;
    keyOf.set(raw, key);
    const members = groups.get(key);
    if (members) members.push(raw);
    else groups.set(key, [raw]);
  }
  let details = 0;
  const kept = new Set<Raw>();
  for (const rows of groups.values()) {
    const [head, ...rest] = rows as [Raw, ...Raw[]];
    kept.add(head);
    for (const raw of rest) {
      if (OWN.every((field) => !raw.text[field])) {
        details += 1;
        continue;
      }
      for (const field of SHARED) {
        if (field === "tax_flag") {
          if (!raw.rates?.length && head.rates) raw.rates = head.rates;
        } else if (!raw.text[field] && head.text[field]) raw.text[field] = head.text[field];
      }
      kept.add(raw);
    }
    // A first row without options above rows with them only describes the product (StoreHub's
    // parent product): its variants are the items.
    if (!head.text.variant && rest.some((raw) => kept.has(raw) && raw.text.variant)) {
      kept.delete(head);
      parents += 1;
    }
  }
  count("parents", parents);
  count("details", details);

  let inactive = 0;
  let variants = 0;
  let paths = 0;
  let taxDefault = 0;
  let byWeight = 0;
  let unknownUnits = 0;
  const rows: SourceRow[] = [];
  for (const raw of raws) {
    if (!kept.has(raw)) continue;
    const text = { ...raw.text };
    for (const field of BOOLEAN_FIELDS) {
      const value = text[field];
      if (value === undefined || value === "") continue;
      const lower = value.toLowerCase();
      const words = options.words?.[field];
      const word =
        words?.values[lower] ?? (YES.has(lower) ? true : NO.has(lower) ? false : undefined);
      const meaning = word ?? words?.otherwise;
      if (meaning !== undefined) text[field] = meaning ? "yes" : "no";
    }
    if (text.archived === "yes" || text.active === "no") {
      inactive += 1;
      continue;
    }
    const rowNotes: RowError[] = [];
    const group = groups.get(keyOf.get(raw) as string) ?? [];
    const siblings = group.filter((row) => kept.has(row)).length;
    let name = text.name ?? "";
    if (text.variant && name !== "") {
      name = `${name} (${text.variant})`;
      variants += 1;
    } else if (siblings > 1 && text.variant === "" && raw !== group[0]) {
      // A later row of a product with no option values of its own: it can't be told apart.
      rowNotes.push({ column: "name", key: "office.import.note.sameName" });
    }

    let category = text.category;
    if (category && options.categoryList) category = category.split(",")[0]?.trim() ?? "";
    if (category && options.categoryPath && category.includes(options.categoryPath)) {
      category =
        category
          .split(options.categoryPath)
          .map((part) => part.trim())
          .filter(Boolean)
          .at(-1) ?? "";
      paths += 1;
    }

    let openPrice = text.open_price;
    let price = text.price;
    if (price !== undefined) {
      if (/^(variable|open|var)$/i.test(price)) {
        price = "";
        openPrice = "yes";
      } else if (price === "" && options.blankPriceIsOpen && !openPrice) {
        openPrice = "yes";
      } else price = looseMoney(price);
    }

    // Tax: a code that is one of the pack's, a rate only one of its codes has, or one tax
    // column marked yes whose rate is; anything else keeps the shop's default and says so.
    let taxCode: string | undefined;
    const stated = text.tax_code || text.tax_rate || (raw.rates?.length ? "flags" : "");
    if (text.tax_code) taxCode = taxCodeFor(context.pack, { code: text.tax_code });
    else if (text.tax_rate) taxCode = taxCodeFor(context.pack, { rate: looseRate(text.tax_rate) });
    else if (raw.rates?.length === 1) taxCode = taxCodeFor(context.pack, { rate: raw.rates[0] });
    if (stated && taxCode === undefined) {
      taxDefault += 1;
      const value =
        text.tax_code || text.tax_rate || (raw.rates ?? []).map((r) => `${r / 100}%`).join(", ");
      rowNotes.push({
        column: "tax_code",
        key: "office.import.note.taxRow",
        params: { value, code: context.defaultTaxCode },
      });
    }

    // Sold by: a unit the file names in any of its words, else its "sold by weight" yes or no
    // (yes is by the kilogram, ADR 0039). A unit it can't tell keeps the item as it is.
    let unit: string | undefined;
    if (text.unit !== undefined && text.unit !== "") {
      unit = looseUnit(text.unit);
      if (unit === undefined) {
        unit = "";
        unknownUnits += 1;
        rowNotes.push({
          column: "unit",
          key: "office.import.note.unitRow",
          params: { value: text.unit },
        });
      }
    } else if (text.sold_by_weight === "yes") {
      unit = "kg";
      byWeight += 1;
    } else if (text.sold_by_weight === "no") unit = "each";
    else if (columns.has("unit") || columns.has("sold_by_weight")) unit = "";

    const cells: SourceRow["cells"] = {};
    const put = (column: ProductColumn, value: string | undefined) => {
      if (value !== undefined) cells[column] = value;
    };
    put("id", text.id);
    put("name", name);
    put("category", category);
    put("price", price);
    put(
      "tax_code",
      taxCode ??
        (columns.has("tax_code") || columns.has("tax_rate") || columns.has("tax_flag")
          ? ""
          : undefined),
    );
    put("sku", text.sku);
    put("barcodes", text.barcodes);
    put("open_price", openPrice);
    put("service_charge", text.service_charge);
    put("send_to_kitchen", text.send_to_kitchen);
    put("unit", unit);
    put("tare", text.tare);
    put("scale_code", text.scale_code);
    const row: SourceRow = { line: raw.line, cells };
    if (rowNotes.length > 0) row.notes = rowNotes;
    if (columns.has("cost") || columns.has("stock")) {
      row.later = {
        ...(columns.has("cost") && {
          cost: text.cost ? looseMoneyValue(text.cost, context.pack, context.decimalComma) : null,
        }),
        ...(columns.has("stock") && { stock: text.stock || null }),
      };
    }
    rows.push(row);
  }
  count("inactive", inactive);
  count("variants", variants);
  count("paths", paths);
  count("taxDefault", taxDefault, { code: context.defaultTaxCode });
  count("byWeight", byWeight);
  count("unitUnknown", unknownUnits);

  const mapped = new Set<ProductColumn>(["name"]);
  for (const row of rows)
    for (const column of Object.keys(row.cells)) mapped.add(column as ProductColumn);
  return { rows, mapped, notes };
}
