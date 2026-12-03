import type { Translate } from "@openkedai/i18n";
import { en, type MessageKey } from "@openkedai/i18n";

/** A problem the hub found in the file or in a row, as a message key and its values. */
export type ImportProblem = {
  column?: string;
  key: string;
  params?: Record<string, string | number>;
};

export type ImportAction = "create" | "update" | "unchanged" | "error";

export type PreviewRow = {
  line: number;
  action: ImportAction;
  productId?: string;
  values: {
    name: string;
    category: string | null;
    price: number | null;
    taxCode: string;
    sku: string | null;
    barcodes: string[];
    openPrice: boolean;
    serviceCharge: boolean;
    sendToKitchen: boolean;
    /** Sold by weight or length (ADR 0039); null: by the piece. */
    unit: "kg" | "l" | "m" | null;
    /** Thousandths of `unit`. */
    tare: number;
    scaleCode: number | null;
    /** ADR 0040; absent from a hub before stock. */
    trackStock?: boolean;
    lowStock?: number | null;
    /** The parent's id, or `line:<n>` for an item this file creates. */
    parentId?: string | null;
    variantLabel?: string | null;
  };
  /** Opening stock or a recount: the level becomes `counted` (thousandths). */
  stock?: { counted: number; expected: number };
  /** A new cost in sen. */
  cost?: number;
  errors: ImportProblem[];
  /** What reading another system's file did to the row (not errors). */
  notes?: ImportProblem[];
};

/** What a column of the file can be read as (the hub's `import/fields.ts`). */
export const IMPORT_FIELDS = [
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
  "id",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Text encodings the owner may choose for a CSV file (the hub's `import/decode.ts`). */
export const IMPORT_ENCODINGS = [
  "utf-8",
  "utf-16le",
  "utf-16be",
  "gb18030",
  "big5",
  "windows-1252",
] as const;
export type ImportEncoding = (typeof IMPORT_ENCODINGS)[number];

/** How the hub read the file; sent back with the save so it reads it the same way. */
export type ImportOptions = {
  source: string;
  encoding?: ImportEncoding;
  mapping: (ImportField | "")[];
};

/** `POST /api/admin/products/import/preview` (ADR 0038). */
export type ImportPreview = {
  fileErrors: ImportProblem[];
  rows: PreviewRow[];
  summary: Record<ImportAction, number> & {
    newCategories: string[];
    /** Rows that set stock, and rows that set a cost (ADR 0040). */
    stock?: number;
    cost?: number;
  };
  fingerprint: string;
  file: { kind: "csv" | "xlsx" | "unknown"; encoding?: ImportEncoding };
  source: { id: string; detected: string; evidence?: "sample" | "docs" };
  columns: { name: string; field: ImportField | ""; samples: string[] }[];
  ignored: string[];
  later: string[];
  notes: ImportProblem[];
  options: ImportOptions;
  sources: { id: string; name: string; evidence: "sample" | "docs" }[];
};

/** What the hub takes in one file, in bytes (`MAX_FILE_BYTES` in routes-import.ts). */
export const MAX_FILE_BYTES = 2_000_000;

/** A file's bytes as base64, the way the import sends them. */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

/**
 * The options after the owner changed one column: that column takes the field, and a field
 * only one column may have leaves the column that had it. OpenKedai's own format reads its
 * header as it is, so changing a column makes it "another file".
 */
export function remap(
  options: ImportOptions,
  index: number,
  field: ImportField | "",
): ImportOptions {
  const multi: readonly string[] = ["variant", "barcodes", "tax_flag"];
  const mapping = options.mapping.map((current, at) => {
    if (at === index) return field;
    return field !== "" && current === field && !multi.includes(field) ? "" : current;
  });
  return {
    ...options,
    source: options.source === "openkedai" ? "other" : options.source,
    mapping,
  };
}

export type ImportResult = {
  created: number;
  updated: number;
  unchanged: number;
  categoriesCreated: number;
  revision: number;
  /** Items whose stock was counted from the file (ADR 0040). */
  stockCounted?: number;
};

/** The columns the import reads, in the export's order. */
export const IMPORT_COLUMNS = [
  "id",
  "name",
  "category",
  "price",
  "tax_code",
  "sku",
  "barcodes",
  "open_price",
  "service_charge",
  "send_to_kitchen",
  "unit",
  "tare",
  "scale_code",
  "track_stock",
  "low_stock",
  "stock",
  "cost",
  "parent",
  "variant_label",
] as const;

/** Rows shown at once: a 2,000-row file stays quick on a cheap phone. */
export const PAGE_SIZE = 100;

const isKey = (key: string): key is MessageKey => Object.hasOwn(en, key);

/**
 * A problem in words. A barcode's `reason` is a code (`checkDigit`) and is put in words too. A key
 * this back office doesn't know (a newer hub) shows as the key rather than nothing.
 */
export function problemText(problem: ImportProblem, t: Translate): string {
  if (!isKey(problem.key)) return problem.key;
  const params = { ...problem.params };
  const reasonKey = `office.barcode.reason.${params.reason}`;
  if (typeof params.reason === "string" && isKey(reasonKey)) params.reason = t(reasonKey);
  return t(problem.key, params);
}

/**
 * Rows that would change something: new and updated items, and items otherwise unchanged whose
 * stock or cost the file sets (ADR 0040). What the Import button counts.
 */
export function changing(preview: ImportPreview): number {
  const stockOnly = preview.rows.filter(
    (row) => row.action === "unchanged" && (row.stock !== undefined || row.cost !== undefined),
  ).length;
  return preview.summary.create + preview.summary.update + stockOnly;
}

/** Whether the file may be imported: no problems anywhere, and something to change. */
/**
 * Whether Import can be pressed: no errors, something to change, and, when the file sets stock,
 * that this person may count stock (`mayManageStock`, from the outlet's stockRole, ADR 0040).
 */
export function canImport(preview: ImportPreview, mayManageStock = true): boolean {
  return (
    preview.fileErrors.length === 0 &&
    preview.summary.error === 0 &&
    changing(preview) > 0 &&
    !countsStockRefused(preview, mayManageStock)
  );
}

/**
 * The file sets stock for some items but this person may not count stock: the hub would answer
 * 403 (`server.session.ownerOnly`) on Import, so the page says so before.
 */
export function countsStockRefused(preview: ImportPreview, mayManageStock: boolean): boolean {
  return !mayManageStock && (preview.summary.stock ?? 0) > 0;
}

/** One page of the preview, optionally only the rows with errors. Pages count from 0. */
export function pageOf<R extends { errors: readonly unknown[] } = PreviewRow>(
  rows: readonly R[],
  onlyErrors: boolean,
  page: number,
  size = PAGE_SIZE,
): { rows: R[]; page: number; pages: number; from: number; to: number; total: number } {
  const kept = onlyErrors ? rows.filter((row) => row.errors.length > 0) : rows;
  const pages = Math.max(1, Math.ceil(kept.length / size));
  const current = Math.min(Math.max(0, page), pages - 1);
  const start = current * size;
  const shown = kept.slice(start, start + size);
  return {
    rows: shown,
    page: current,
    pages,
    from: shown.length > 0 ? start + 1 : 0,
    to: start + shown.length,
    total: kept.length,
  };
}

/** Text read from a file that wasn't UTF-8 has U+FFFD where the bytes didn't decode. */
export function looksMisdecoded(text: string): boolean {
  return text.includes("�");
}
