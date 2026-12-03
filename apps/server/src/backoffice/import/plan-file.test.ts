import { describe, expect, it } from "vitest";
import { IMPORT_LIMITS, type ProductState } from "../product-csv";
import { exportProductsCsv } from "../product-csv-export";
import { guessMapping, headerKey, taxFlagRate } from "./fields";
import { context } from "./fixtures.testkit";
import { planFile } from "./plan-file";
import { makeXlsx } from "./xlsx.testkit";

const bytes = (text: string) => Buffer.from(text, "utf8");

describe("guessing a mapping from the header", () => {
  it("knows English, Malay and Chinese words, and other systems' wording", () => {
    expect(
      guessMapping(["Nama Produk", "Kategori", "Harga (RM)", "Kod Bar", "Kod Produk", "Stok"]),
    ).toEqual(["name", "category", "price", "barcodes", "sku", "stock"]);
    // "Harga jual" is as common as "harga jualan" for a selling price.
    expect(guessMapping(["Nama Barang", "Harga Jual (RM)", "Kos"])).toEqual([
      "name",
      "price",
      "cost",
    ]);
    expect(guessMapping(["商品名称", "分类", "售价", "条码", "货号", "成本"])).toEqual([
      "name",
      "category",
      "price",
      "barcodes",
      "sku",
      "cost",
    ]);
    expect(guessMapping(["Item Name*", "Selling Price", "UPC", "EAN", "Notes"])).toEqual([
      "name",
      "price",
      "barcodes",
      "barcodes",
      "",
    ]);
  });

  it("gives a field to one column only, and never takes another system's id as OpenKedai's", () => {
    expect(guessMapping(["ID", "Name", "Price", "Retail price"])).toEqual([
      "",
      "name",
      "price",
      "",
    ]);
    expect(guessMapping(["id", "name", "price"])).toEqual(["id", "name", "price"]);
  });

  it("reads a tax column's rate from its header", () => {
    expect(taxFlagRate('Tax - "SST" (6%)')).toBe(600);
    expect(taxFlagRate("Tax - Service tax (8.0%)")).toBe(800);
    expect(taxFlagRate("Tax")).toBeUndefined();
    expect(headerKey(" Price [Kedai 1] ")).toBe("price");
  });
});

describe("planFile", () => {
  it("maps any file from its header, with prices written with RM", () => {
    const plan = planFile(
      bytes(
        "Nama Produk,Kategori,Harga (RM),Kod Bar,Catatan\nAir Mineral,Minuman,RM 1.50,,sejuk\n",
      ),
      {},
      context(),
    );
    expect(plan.source).toEqual({ id: "other", detected: "other" });
    expect(plan.rows[0]?.values).toMatchObject({
      name: "Air Mineral",
      category: "Minuman",
      price: 150,
    });
    expect(plan.ignored).toEqual(["Catatan"]);
    expect(plan.columns[0]).toEqual({
      name: "Nama Produk",
      field: "name",
      samples: ["Air Mineral"],
    });
  });

  it("takes the owner's mapping, which then travels with the options", () => {
    const file = bytes("Product,Code,Amount\nKopi,K1,2.20\n");
    const guessed = planFile(file, {}, context());
    expect(guessed.options.mapping).toEqual(["name", "sku", ""]);
    expect(guessed.rows[0]?.errors.map((e) => e.key)).toEqual(["office.import.error.price"]);
    const mapped = planFile(file, { mapping: ["name", "sku", "price"] }, context());
    expect(mapped.rows[0]?.values).toMatchObject({ name: "Kopi", sku: "K1", price: 220 });
    expect(mapped.options).toEqual({
      source: "other",
      encoding: "utf-8",
      mapping: ["name", "sku", "price"],
    });
    expect(planFile(file, { mapping: ["name"] }, context()).fileErrors).toEqual([
      { key: "office.import.error.mapping" },
    ]);
    expect(planFile(file, { mapping: ["", "sku", "price"] }, context()).fileErrors).toEqual([
      { key: "office.import.error.noName" },
    ]);
    expect(planFile(file, { mapping: ["name", "price", "price"] }, context()).fileErrors).toEqual([
      { key: "office.import.error.columnTwice", params: { column: "Amount" } },
    ]);
  });

  it("keeps OpenKedai's own format as strict as before, whatever else is chosen", () => {
    const own = planFile(bytes("name,price\nKopi,2.20\n"), {}, context());
    expect(own.source).toEqual({ id: "openkedai", detected: "openkedai" });
    expect(own.notes).toEqual([]);
    // A column the import doesn't know: another file, mapped; as OpenKedai's own, refused.
    const extra = bytes("name,colour\nKopi,red\n");
    expect(planFile(extra, {}, context()).source.id).toBe("other");
    expect(planFile(extra, { source: "openkedai" }, context()).fileErrors).toEqual([
      { key: "office.import.error.column", params: { column: "colour" } },
    ]);
  });

  it("reads an Excel file's first sheet like a CSV file", () => {
    const file = makeXlsx([
      ["Item Name", "Price", "Barcode", "SKU"],
      ["Milo 1kg", 29.9, 9556001234568, "007"],
      ["Gula", "3.20", "", ""],
    ]);
    const plan = planFile(file, {}, context());
    expect(plan.file).toEqual({ kind: "xlsx" });
    expect(plan.options).toEqual({
      source: "other",
      mapping: ["name", "price", "barcodes", "sku"],
    });
    expect(
      plan.rows.map((row) => [
        row.values.name,
        row.values.price,
        row.values.barcodes,
        row.values.sku,
      ]),
    ).toEqual([
      ["Milo 1kg", 2990, ["9556001234568"], "007"],
      ["Gula", 320, [], null],
    ]);
  });

  it("keeps a formula in a cell as text, which the export quotes again", () => {
    const plan = planFile(
      makeXlsx([
        ["Name", "Price"],
        ["=cmd|' /C calc'!A0", 1],
      ]),
      {},
      context(),
    );
    const name = plan.rows[0]?.values.name ?? "";
    expect(name).toBe("=cmd|' /C calc'!A0");
    const product: ProductState = {
      id: "p1",
      name,
      price: 100,
      taxCode: "NT",
      categoryId: null,
      sku: null,
      barcodes: [],
      openPrice: false,
      serviceCharge: false,
      sendToKitchen: false,
    };
    expect(exportProductsCsv([product], [], context().pack)).toContain("p1,'=cmd|' /C calc'!A0,");
  });

  it("refuses 100,000 rows, in a CSV or an Excel file", () => {
    const many = `Name,Price\n${"Kopi,1\n".repeat(100_000)}`;
    const tooMany = { key: "office.import.error.tooMany", params: { max: IMPORT_LIMITS.rows } };
    expect(planFile(bytes(many), {}, context()).fileErrors).toEqual([tooMany]);
    const sheet = makeXlsx([["Name"], ...Array.from({ length: 100_000 }, () => ["Kopi"])]);
    expect(planFile(sheet, {}, context()).fileErrors).toEqual([tooMany]);
  });

  it("says what it can't read: an old .xls, a binary file, the wrong encoding", () => {
    expect(planFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1]), {}, context()).fileErrors).toEqual([
      { key: "office.import.error.xls" },
    ]);
    expect(
      planFile(Buffer.from([0x63, 0x61, 0x66, 0xe9]), { encoding: "utf-8" }, context()).fileErrors,
    ).toEqual([{ key: "office.import.error.encoding" }]);
  });
});
