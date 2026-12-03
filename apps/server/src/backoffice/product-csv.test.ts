import { newProductDefaults } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { describe, expect, it } from "vitest";
import { IMPORT_LIMITS, type ImportContext, type ProductState, planImport } from "./product-csv";
import { exportProductsCsv } from "./product-csv-export";
import { parseCsv } from "./product-csv-parse";

const milo: ProductState = {
  id: "p-milo",
  name: "Milo 1kg",
  price: 2990,
  taxCode: "NT",
  categoryId: "c-drinks",
  sku: "MILO-1KG",
  barcodes: ["9556001234568"],
  openPrice: false,
  serviceCharge: false,
  sendToKitchen: false,
};
const kopi: ProductState = {
  ...milo,
  id: "p-kopi",
  name: "Kopi O",
  price: 220,
  taxCode: "SR6",
  sku: null,
  barcodes: [],
  serviceCharge: true,
  sendToKitchen: true,
};

const context = (overrides: Partial<ImportContext> = {}): ImportContext => ({
  pack: malaysia,
  defaults: newProductDefaults(malaysia, "retail"),
  products: [milo, kopi],
  archivedCount: 0,
  barcodeRows: 1,
  categories: [{ id: "c-drinks", name: "Drinks" }],
  ...overrides,
});

const lines = (...rows: string[]) => `${rows.join("\r\n")}\r\n`;

describe("parseCsv", () => {
  it("reads quotes, separators and line breaks inside cells, CRLF or LF, and a BOM", () => {
    const parsed = parseCsv('﻿name,price\n"Kopi, ""O""",2.20\r\n"Two\nlines",1\n\n,\n');
    expect(parsed).toEqual({
      separator: ",",
      header: ["name", "price"],
      records: [
        { line: 2, cells: ['Kopi, "O"', "2.20"] },
        { line: 3, cells: ["Two\nlines", "1"] },
      ],
    });
  });

  it("takes ; as the separator when the header has more of them", () => {
    expect(parseCsv("name;price\nKopi;2,20\n")).toMatchObject({
      separator: ";",
      records: [{ cells: ["Kopi", "2,20"] }],
    });
  });

  it("refuses an empty file and an unclosed quote", () => {
    expect(parseCsv("\n\n")).toEqual({ key: "office.import.error.header" });
    expect(parseCsv('name\n"Kopi\n')).toEqual({
      key: "office.import.error.quote",
      params: { line: 2 },
    });
  });
});

describe("planImport", () => {
  it("creates, updates and leaves alone, matching by id then SKU", () => {
    const plan = planImport(
      lines(
        "Name,SKU,Price,Barcodes,Category",
        "Milo 1kg,milo-1kg,29.90,9556001234568,Drinks",
        "Horlicks 1kg,HRL-1KG,27.50,036000291452,Malted drinks",
        "Kopi O,,2.50,,drinks",
      ),
      context(),
    );
    expect(plan.fileErrors).toEqual([]);
    expect(plan.rows.map((row) => [row.line, row.action, row.productId])).toEqual([
      // Matched by SKU without case; the SKU's new spelling is a change.
      [2, "update", "p-milo"],
      [3, "create", undefined],
      [4, "create", undefined],
    ]);
    expect(plan.rows[1]?.values).toEqual({
      name: "Horlicks 1kg",
      category: "Malted drinks",
      price: 2750,
      taxCode: "NT",
      sku: "HRL-1KG",
      barcodes: ["0036000291452"],
      openPrice: false,
      serviceCharge: false,
      sendToKitchen: false,
      unit: null,
      tare: 0,
      scaleCode: null,
      trackStock: false,
      lowStock: null,
      parentId: null,
      variantLabel: null,
    });
    expect(plan.summary).toEqual({
      create: 2,
      update: 1,
      unchanged: 0,
      error: 0,
      newCategories: ["Malted drinks"],
      stock: 0,
      cost: 0,
    });
  });

  it("keeps stored values for empty cells on an update, and uses the defaults on a create", () => {
    const plan = planImport(
      lines(
        "id,name,price,tax_code,service_charge,send_to_kitchen,open_price",
        "p-kopi,Kopi O Kosong,,,,,",
        ",Sayur,,,,,yes",
        ",Teh,1.80,sr8,Y,1,n",
      ),
      context(),
    );
    expect(plan.rows.map((row) => row.action)).toEqual(["update", "create", "create"]);
    expect(plan.rows[0]?.values).toMatchObject({
      name: "Kopi O Kosong",
      price: 220,
      taxCode: "SR6",
      serviceCharge: true,
      category: "Drinks",
    });
    expect(plan.rows[1]?.values).toMatchObject({ price: 0, openPrice: true, taxCode: "NT" });
    expect(plan.rows[2]?.values).toMatchObject({
      price: 180,
      taxCode: "SR8",
      serviceCharge: true,
      sendToKitchen: true,
      openPrice: false,
    });
  });

  it("reports each row's errors by column, never guessing a price", () => {
    const plan = planImport(
      lines(
        "id,name,price,tax_code,barcodes,service_charge",
        "nope,Ghost,1.00,,,",
        ",,1.00,,,",
        ",Bad price,1.234,,,",
        ",No price,,,,",
        ",Negative,-1,,,",
        ",Tax,1,GST,,",
        ",Check digit,1,,4006381333932,",
        ",Excel,1,,9.55600123456E+12,",
        ",Flag,1,,,maybe",
        ",Taken,1,,9556001234568,",
      ),
      context(),
    );
    const errors = plan.rows.map((row) => row.errors.map((e) => `${e.column}:${e.key}`));
    expect(errors).toEqual([
      ["id:office.import.error.id"],
      ["name:office.import.error.name"],
      ["price:office.import.error.price"],
      ["price:office.import.error.price"],
      ["price:office.import.error.price"],
      ["tax_code:office.import.error.taxCode"],
      ["barcodes:office.import.error.barcode"],
      ["barcodes:office.import.error.excel"],
      ["service_charge:office.import.error.boolean"],
      ["barcodes:office.import.error.barcodeTaken"],
    ]);
    expect(plan.rows[6]?.errors[0]?.params).toEqual({
      code: "4006381333932",
      reason: "checkDigit",
    });
    expect(plan.rows[9]?.errors[0]?.params).toEqual({ code: "9556001234568", product: "Milo 1kg" });
    expect(plan.summary.error).toBe(10);
    expect(plan.rows.every((row) => row.action === "error")).toBe(true);
  });

  it("refuses two rows about one product, one code twice, and an ambiguous SKU", () => {
    const twin = { ...kopi, id: "p-kopi2", sku: "dup" };
    const plan = planImport(
      lines(
        "id,name,sku,barcodes,price",
        "p-kopi,Kopi,,,",
        "p-kopi,Kopi again,,,",
        ",New A,NEW-1,4006381333931,1",
        ",New B,new-1,4006381333931,1",
        ",Which,DUP,,1",
      ),
      context({ products: [milo, kopi, twin, { ...twin, id: "p-kopi3" }] }),
    );
    expect(plan.rows.map((row) => row.errors.map((e) => e.key.split(".").at(-1)))).toEqual([
      ["duplicateRow"],
      ["duplicateRow"],
      [],
      ["skuRepeated", "barcodeRepeated"],
      ["skuAmbiguous"],
    ]);
    expect(plan.rows[3]?.errors[1]?.params).toEqual({ code: "4006381333931", line: 4 });
  });

  it("lets a code move between products the file rewrites, and refuses a taken SKU", () => {
    const plan = planImport(
      lines(
        "id,name,barcodes,sku",
        "p-milo,Milo 1kg,4006381333931,",
        "p-kopi,Kopi O,9556001234568,MILO-1KG",
      ),
      context(),
    );
    expect(plan.rows[0]?.action).toBe("update");
    // Milo keeps its SKU (empty cell), so Kopi can't take it; its code moved away from Milo.
    expect(plan.rows[1]?.errors.map((e) => e.key)).toEqual(["office.import.error.skuRepeated"]);
    const taken = planImport(lines("id,name,sku", "p-kopi,Kopi O,milo-1kg"), context());
    expect(taken.rows[0]?.errors).toEqual([
      {
        column: "sku",
        key: "office.import.error.skuTaken",
        params: { sku: "milo-1kg", product: "Milo 1kg" },
      },
    ]);
  });

  it("refuses files with unknown columns, no name, bad encoding or too many rows", () => {
    expect(planImport("name,colour\nKopi,red\n", context()).fileErrors).toEqual([
      { key: "office.import.error.column", params: { column: "colour" } },
    ]);
    expect(planImport("price\n1\n", context()).fileErrors).toEqual([
      { key: "office.import.error.column", params: { column: "name" } },
    ]);
    expect(planImport("name\nKop�\n", context()).fileErrors).toEqual([
      { key: "office.import.error.encoding" },
    ]);
    const many = `name,price\n${"Kopi,1\n".repeat(IMPORT_LIMITS.rows + 1)}`;
    expect(planImport(many, context()).fileErrors).toEqual([
      { key: "office.import.error.tooMany", params: { max: IMPORT_LIMITS.rows } },
    ]);
    const full = planImport(
      "name,price\nKopi,1\n",
      context({ archivedCount: IMPORT_LIMITS.products - 2 }),
    );
    expect(full.fileErrors).toEqual([
      { key: "office.import.error.tooMany", params: { max: IMPORT_LIMITS.products } },
    ]);
  });

  it("ignores empty columns Excel leaves at the end, and refuses a column named twice", () => {
    const trailing = planImport(lines("name,price,,", "Kopi,1.00,,", "Teh,1.20,,"), context());
    expect(trailing.fileErrors).toEqual([]);
    expect(trailing.rows.map((row) => row.action)).toEqual(["create", "create"]);
    // An unnamed column with something in it is still refused: its cells would be lost.
    expect(planImport(lines("name,", "Kopi,red"), context()).fileErrors).toEqual([
      { key: "office.import.error.column", params: { column: "" } },
    ]);
    expect(planImport(lines("name,price,Price", "Kopi,1.00,9.00"), context()).fileErrors).toEqual([
      { key: "office.import.error.columnTwice", params: { column: "price" } },
    ]);
  });

  it("reads commas in a price only as thousands separators in a ,-separated file", () => {
    const plan = planImport(
      lines("name,price", 'A,"1,234.50"', 'B,"12,90"', 'C,"1,2,3"', 'D,"1234,567.00"', "E,5."),
      context(),
    );
    expect(plan.rows.map((row) => row.values.price)).toEqual([123450, null, null, null, 500]);
    expect(plan.rows.map((row) => row.action)).toEqual([
      "create",
      "error",
      "error",
      "error",
      "create",
    ]);
  });

  it("gives back the leading zeros Excel drops from a product's own barcodes", () => {
    // Exported 0036000291452 and 01234565; Excel saved them as numbers: 36000291452, 1234565.
    const upc = { ...milo, barcodes: ["0036000291452", "01234565"] };
    const plan = planImport(
      lines("id,name,barcodes", "p-milo,Milo 1kg,36000291452|1234565"),
      context({ products: [upc, kopi] }),
    );
    expect(plan.rows[0]?.action).toBe("unchanged");
    expect(plan.rows[0]?.values.barcodes).toEqual(["0036000291452", "01234565"]);
    // A shop's own number that only looks like it, on another product, is kept as typed.
    const other = planImport(
      lines("id,name,barcodes", "p-kopi,Kopi O,36000291452"),
      context({ products: [upc, kopi] }),
    );
    expect(other.rows[0]?.values.barcodes).toEqual(["36000291452"]);
    // The same for a SKU of digits, on the row of its own product.
    const sku = planImport(
      lines("id,name,sku", "p-milo,Milo 1kg,7"),
      context({ products: [{ ...milo, sku: "007" }, kopi] }),
    );
    expect(sku.rows[0]?.action).toBe("unchanged");
  });

  it("caps the barcodes on one row and in the shop, so the catalog sync can carry them", () => {
    const codes = (count: number, from = 0) =>
      Array.from({ length: count }, (_, index) => `SHOP${from + index}`).join("|");
    const plan = planImport(
      lines("name,price,barcodes", `Many,1,${codes(IMPORT_LIMITS.barcodesPerProduct + 1)}`),
      context(),
    );
    expect(plan.rows[0]?.errors).toEqual([
      {
        column: "barcodes",
        key: "office.import.error.barcodeCount",
        params: { max: IMPORT_LIMITS.barcodesPerProduct },
      },
    ]);
    const full = planImport(
      lines("name,price,barcodes", `A,1,${codes(3)}`, "B,1,"),
      context({ barcodeRows: IMPORT_LIMITS.barcodes - 2 }),
    );
    expect(full.fileErrors).toEqual([
      { key: "office.import.error.tooManyBarcodes", params: { max: IMPORT_LIMITS.barcodes } },
    ]);
    expect(
      planImport(
        lines("name,price,barcodes", `A,1,${codes(2)}`),
        context({ barcodeRows: IMPORT_LIMITS.barcodes - 2 }),
      ).fileErrors,
    ).toEqual([]);
  });

  it("reads a comma as the decimal mark in a ;-separated file", () => {
    const plan = planImport("name;price\nKopi O;2,50\nBig;1,290\n", context());
    expect(plan.rows[0]?.values.price).toBe(250);
    expect(plan.rows[1]?.action).toBe("error");
  });
});

describe("exportProductsCsv", () => {
  it("writes the import's columns, and imports back with nothing to change", () => {
    const odd = {
      ...kopi,
      id: "p-odd",
      name: '=SUM(A1), "quoted"',
      sku: "-5",
      barcodes: ["A1", "B2"],
    };
    const text = exportProductsCsv(
      [milo, kopi, odd],
      [{ id: "c-drinks", name: "Drinks" }],
      malaysia,
    );
    expect(text.split("\r\n").slice(0, 2)).toEqual([
      "id,name,category,price,tax_code,sku,barcodes,open_price,service_charge,send_to_kitchen,unit,tare,scale_code,track_stock,low_stock,stock,cost,parent,variant_label",
      "p-milo,Milo 1kg,Drinks,29.90,NT,MILO-1KG,9556001234568,no,no,no,,,,no,,,,,",
    ]);
    const plan = planImport(text, context({ products: [milo, kopi, odd] }));
    expect(plan.fileErrors).toEqual([]);
    expect(plan.rows.map((row) => row.action)).toEqual(["unchanged", "unchanged", "unchanged"]);
  });
});
