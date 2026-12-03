import { createTranslator } from "@openkedai/i18n";
import { describe, expect, it } from "vitest";
import {
  canImport,
  changing,
  countsStockRefused,
  IMPORT_ENCODINGS,
  IMPORT_FIELDS,
  type ImportPreview,
  looksMisdecoded,
  type PreviewRow,
  pageOf,
  problemText,
  remap,
  toBase64,
} from "./import";

const t = createTranslator("en");

const row = (line: number, errors = 0): PreviewRow => ({
  line,
  action: errors ? "error" : "create",
  values: {
    name: `Item ${line}`,
    category: null,
    price: 100,
    taxCode: "NT",
    sku: null,
    barcodes: [],
    openPrice: false,
    serviceCharge: false,
    sendToKitchen: false,
    unit: null,
    tare: 0,
    scaleCode: null,
  },
  errors: Array.from({ length: errors }, () => ({
    column: "price",
    key: "office.import.error.price",
  })),
});

const preview = (summary: Partial<ImportPreview["summary"]>, fileErrors = 0): ImportPreview => ({
  fileErrors: Array.from({ length: fileErrors }, () => ({ key: "office.import.error.header" })),
  rows: [],
  summary: { create: 0, update: 0, unchanged: 0, error: 0, newCategories: [], ...summary },
  fingerprint: "f",
  file: { kind: "csv", encoding: "utf-8" },
  source: { id: "openkedai", detected: "openkedai" },
  columns: [],
  ignored: [],
  later: [],
  notes: [],
  options: { source: "openkedai", encoding: "utf-8", mapping: [] },
  sources: [],
});

describe("problemText", () => {
  it("puts a barcode's reason in words", () => {
    expect(
      problemText(
        {
          column: "barcodes",
          key: "office.import.error.barcode",
          params: { code: "4006381333932", reason: "checkDigit" },
        },
        t,
      ),
    ).toBe(
      "4006381333932 isn't a valid barcode. The last digit (the check digit) doesn't match: check the number.",
    );
  });

  it("fills the other keys' values", () => {
    expect(
      problemText(
        { key: "office.import.error.barcodeRepeated", params: { code: "123", line: 7 } },
        t,
      ),
    ).toBe("Barcode 123 is also on line 7.");
  });

  it("shows a key it doesn't know as it is", () => {
    expect(problemText({ key: "office.import.error.fromTheFuture" }, t)).toBe(
      "office.import.error.fromTheFuture",
    );
  });
});

describe("canImport", () => {
  it("needs no errors and something to change", () => {
    expect(canImport(preview({ create: 3, update: 1 }))).toBe(true);
    expect(changing(preview({ create: 3, update: 1, unchanged: 9 }))).toBe(4);
    expect(canImport(preview({ create: 3, error: 1 }))).toBe(false);
    expect(canImport(preview({ create: 3 }, 1))).toBe(false);
    expect(canImport(preview({ unchanged: 5 }))).toBe(false);
  });

  it("counts an unchanged item whose stock or cost the file sets", () => {
    const counted = {
      ...row(2),
      action: "unchanged" as const,
      stock: { counted: 5000, expected: 2000 },
    };
    const costed = { ...row(3), action: "unchanged" as const, cost: 450 };
    const plain = { ...row(4), action: "unchanged" as const };
    const file = {
      ...preview({ unchanged: 3, stock: 1, cost: 1 }),
      rows: [counted, costed, plain],
    };
    expect(changing(file)).toBe(2);
    expect(canImport(file)).toBe(true);
  });

  it("refuses a file that sets stock when the shop keeps stock to owners and this is a manager", () => {
    const counted = { ...row(2), stock: { counted: 5000, expected: 2000 } };
    const stocked = { ...preview({ create: 1, stock: 1 }), rows: [counted] };
    const plain = preview({ create: 1 });
    // The hub answers 403 server.session.ownerOnly on Import in exactly this case.
    expect(countsStockRefused(stocked, false)).toBe(true);
    expect(canImport(stocked, false)).toBe(false);
    expect(countsStockRefused(stocked, true)).toBe(false);
    expect(canImport(stocked, true)).toBe(true);
    expect(countsStockRefused(plain, false)).toBe(false);
    expect(canImport(plain, false)).toBe(true);
    // A hub from before stock sends no count.
    const older = preview({ create: 1 });
    delete (older.summary as { stock?: number }).stock;
    expect(countsStockRefused(older, false)).toBe(false);
  });
});

describe("pageOf", () => {
  const rows = Array.from({ length: 2000 }, (_, i) =>
    row(i + 2, [10, 900, 1999].includes(i) ? 1 : 0),
  );

  it("pages 2,000 rows a hundred at a time", () => {
    const first = pageOf(rows, false, 0);
    expect(first).toMatchObject({ page: 0, pages: 20, from: 1, to: 100, total: 2000 });
    expect(first.rows).toHaveLength(100);
    expect(pageOf(rows, false, 19)).toMatchObject({ from: 1901, to: 2000 });
  });

  it("keeps the page in range", () => {
    expect(pageOf(rows, false, 99).page).toBe(19);
    expect(pageOf(rows, false, -3).page).toBe(0);
  });

  it("shows only rows with errors when asked", () => {
    const errors = pageOf(rows, true, 0);
    expect(errors.rows.map((r) => r.line)).toEqual([12, 902, 2001]);
    expect(errors).toMatchObject({ pages: 1, from: 1, to: 3, total: 3 });
    expect(pageOf([], true, 0)).toMatchObject({ pages: 1, from: 0, to: 0, total: 0 });
  });
});

describe("looksMisdecoded", () => {
  it("spots the replacement character", () => {
    expect(looksMisdecoded("name\nCaf�")).toBe(true);
    expect(looksMisdecoded("name\nCafé")).toBe(false);
  });
});

describe("the mapping step", () => {
  it("has words for every field and encoding in each language", () => {
    for (const lang of ["en", "ms", "zh-Hans"] as const) {
      const tr = createTranslator(lang);
      for (const field of IMPORT_FIELDS) {
        expect(tr(`office.import.field.${field}`)).not.toBe(`office.import.field.${field}`);
      }
      for (const encoding of IMPORT_ENCODINGS) {
        expect(tr(`office.import.encoding.${encoding}`)).not.toContain("office.");
      }
    }
  });

  it("moves a single field to the column chosen, and keeps fields several columns share", () => {
    const options = { source: "loyverse", mapping: ["name", "price", "variant", ""] as const };
    expect(remap({ ...options, mapping: [...options.mapping] }, 3, "price")).toEqual({
      source: "loyverse",
      mapping: ["name", "", "variant", "price"],
    });
    expect(remap({ ...options, mapping: [...options.mapping] }, 3, "variant").mapping).toEqual([
      "name",
      "price",
      "variant",
      "variant",
    ]);
    expect(remap({ source: "openkedai", mapping: ["name", "price"] }, 1, "").source).toBe("other");
  });

  it("sends a file's bytes as base64", () => {
    expect(toBase64(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff]))).toBe("UEsDBP8=");
    const big = new Uint8Array(100_000).fill(65);
    expect(atob(toBase64(big))).toHaveLength(100_000);
  });
});
