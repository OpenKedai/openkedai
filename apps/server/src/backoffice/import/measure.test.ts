/**
 * Items sold by weight or length (ADR 0039) through every way into the import: OpenKedai's own
 * columns, another system's file by its preset or the mapping step, and an Excel workbook.
 */
import { describe, expect, it } from "vitest";
import type { ProductState } from "../product-csv";
import { guessMapping } from "./fields";
import {
  context,
  EASYSTORE,
  IREAP,
  LOYVERSE,
  ODOO,
  SHOPIFY_CLASSIC,
  SQUARE,
  STOREHUB,
  ZETTLE,
} from "./fixtures.testkit";
import { planFile } from "./plan-file";
import { looseUnit } from "./values";
import { makeXlsx } from "./xlsx.testkit";

const bytes = (text: string) => Buffer.from(text, "utf8");

const prawns: ProductState = {
  id: "p-prawns",
  name: "Prawns",
  price: 1290,
  taxCode: "NT",
  categoryId: null,
  sku: "PRAWN",
  barcodes: [],
  openPrice: false,
  serviceCharge: false,
  sendToKitchen: false,
  unit: "kg",
  tare: 15,
  scaleCode: 1234,
};

const measureOf = (row: { values: { unit: unknown; tare: unknown; scaleCode: unknown } }) => ({
  unit: row.values.unit,
  tare: row.values.tare,
  scaleCode: row.values.scaleCode,
});

describe("the mapping step's words for weighed items", () => {
  it("knows sold by, tare and scale code in English, Malay and Chinese", () => {
    expect(guessMapping(["Name", "Price", "Unit", "Tare", "Scale code"])).toEqual([
      "name",
      "price",
      "unit",
      "tare",
      "scale_code",
    ]);
    expect(guessMapping(["Nama", "Harga", "Unit jualan", "Tara", "Kod penimbang"])).toEqual([
      "name",
      "price",
      "unit",
      "tare",
      "scale_code",
    ]);
    expect(guessMapping(["名称", "售价", "单位", "皮重", "秤码", "按重量出售"])).toEqual([
      "name",
      "price",
      "unit",
      "tare",
      "scale_code",
      "sold_by_weight",
    ]);
  });

  it("never takes a parcel's weight for how an item is sold", () => {
    expect(guessMapping(["Name", "Weight", "Weight Unit", "Variant Grams"])).toEqual([
      "name",
      "",
      "",
      "",
    ]);
  });

  it("reads unit words without guessing at other units", () => {
    expect(looseUnit("Kilogram")).toBe("kg");
    expect(looseUnit(" KG ")).toBe("kg");
    expect(looseUnit("per kg")).toBe("kg");
    expect(looseUnit("公斤")).toBe("kg");
    expect(looseUnit("Litre")).toBe("l");
    expect(looseUnit("meter")).toBe("m");
    expect(looseUnit("pcs")).toBe("each");
    expect(looseUnit("biji")).toBe("each");
    expect(looseUnit("个")).toBe("each");
    expect(looseUnit("g")).toBeUndefined();
    expect(looseUnit("lb")).toBeUndefined();
    expect(looseUnit("box")).toBeUndefined();
  });
});

describe("a mapped file with weighed items", () => {
  it("imports sold by, tare and scale code from a Malay file", () => {
    const plan = planFile(
      bytes(
        [
          "Nama,Harga,Unit jualan,Tara,Kod penimbang",
          "Udang,12.90,Kilogram,0.015,101",
          "Minyak,8.50,liter,,",
          "Roti,6.50,pcs,,",
          "Kotak,3.00,box,,",
        ].join("\n"),
      ),
      {},
      context(),
    );
    expect(plan.fileErrors).toEqual([]);
    expect(plan.source.id).toBe("other");
    expect(plan.rows.map((row) => row.action)).toEqual(["create", "create", "create", "create"]);
    expect(plan.rows.map(measureOf)).toEqual([
      { unit: "kg", tare: 15, scaleCode: 101 },
      { unit: "l", tare: 0, scaleCode: null },
      { unit: null, tare: 0, scaleCode: null },
      { unit: null, tare: 0, scaleCode: null },
    ]);
    expect(plan.rows[3]?.notes).toEqual([
      { column: "unit", key: "office.import.note.unitRow", params: { value: "box" } },
    ]);
    expect(plan.notes).toContainEqual({
      key: "office.import.note.unitUnknown",
      params: { count: 1 },
    });
  });

  it("keeps a stored unit, tare and code when the cells are empty, as every column", () => {
    const plan = planFile(
      bytes(["名称,SKU,售价,单位,皮重,秤码", "Prawns,PRAWN,13.90,,,"].join("\n")),
      {},
      context({ products: [prawns] }),
    );
    expect(plan.rows[0]?.action).toBe("update");
    expect(measureOf(plan.rows[0] as never)).toEqual({ unit: "kg", tare: 15, scaleCode: 1234 });
  });

  it("checks the cells as OpenKedai's own columns are checked", () => {
    const plan = planFile(
      bytes(
        [
          "Name,Price,Unit,Tare,Scale code,Price at sale",
          "Beef,25.90,kg,abc,1234,",
          "Fish,,kg,,77,yes",
          "Squid,30.00,kg,,0,",
        ].join("\n"),
      ),
      {},
      context({ products: [prawns] }),
    );
    expect(plan.rows.map((row) => row.errors.map((error) => error.key))).toEqual([
      ["office.import.error.tare", "office.import.error.scaleCodeTaken"],
      ["office.import.error.measuredOpenPrice"],
      ["office.import.error.scaleCode"],
    ]);
  });
});

describe("presets and how items are sold", () => {
  it("maps Loyverse's Sold by weight: yes is per kilogram, no is by the piece", () => {
    const file = LOYVERSE.replace(
      "nasi-lemak,10003,Nasi Lemak,Food,,N,",
      "nasi-lemak,10003,Nasi Lemak,Food,,Y,",
    );
    const plan = planFile(bytes(file), {}, context());
    expect(plan.source.id).toBe("loyverse");
    expect(plan.columns.find((column) => column.name === "Sold by weight")?.field).toBe(
      "sold_by_weight",
    );
    expect(plan.rows.map((row) => [row.values.name, row.values.unit])).toEqual([
      ["Teh Tarik (Regular)", null],
      ["Teh Tarik (Large)", null],
      ["Nasi Lemak", "kg"],
    ]);
    expect(plan.notes).toContainEqual({ key: "office.import.note.byWeight", params: { count: 1 } });
  });

  it("turns a Loyverse N into by the piece on an item sold by weight", () => {
    const file = LOYVERSE.split("\r\n")
      .slice(0, 1)
      .concat(["prawns,PRAWN,Prawns,,,N,,,,,,,,,,,N,Y,12.90,,,N,N", ""])
      .join("\r\n");
    const plan = planFile(bytes(file), {}, context({ products: [prawns] }));
    expect(plan.rows[0]?.action).toBe("update");
    expect(plan.rows[0]?.values.unit).toBeNull();
  });

  it("lists other systems' unit and parcel weight columns as not imported", () => {
    const cases: [string, string, string[]][] = [
      [STOREHUB, "storehub", ["Unit"]],
      [SQUARE, "square", ["Unit and Precision"]],
      [IREAP, "ireap", ["UnitOfMeasure"]],
      [ZETTLE, "zettle", ["Custom unit"]],
      [EASYSTORE, "easystore", ["Weight", "Weight Unit"]],
      [SHOPIFY_CLASSIC, "shopify", ["Variant Grams"]],
      [ODOO, "odoo", ["Weight"]],
    ];
    for (const [file, id, names] of cases) {
      const plan = planFile(bytes(file), {}, context());
      expect(plan.source.id, id).toBe(id);
      for (const name of names) {
        expect(plan.columns.find((column) => column.name === name)?.field, `${id} ${name}`).toBe(
          "",
        );
      }
      expect(plan.rows.every((row) => row.values.unit === null)).toBe(true);
    }
    // A filled one is listed as not imported, like any column left out.
    expect(planFile(bytes(IREAP), {}, context()).ignored).toContain("UnitOfMeasure");
    expect(planFile(bytes(EASYSTORE), {}, context()).ignored).toContain("Weight Unit");
  });
});

describe("an Excel file with weighed items", () => {
  it("reads OpenKedai's own columns from a workbook", () => {
    const plan = planFile(
      makeXlsx([
        ["name", "price", "unit", "tare", "scale_code"],
        ["Prawns", "12.90", "KG", "0.015", 1234],
        ["Rope", 3.5, "m", "", ""],
        ["Bread", "6.50", "each", "0", ""],
        ["Rice", "5.00", "g", "", ""],
      ]),
      {},
      context(),
    );
    expect(plan.file.kind).toBe("xlsx");
    expect(plan.source.id).toBe("openkedai");
    expect(plan.rows.map(measureOf).slice(0, 3)).toEqual([
      { unit: "kg", tare: 15, scaleCode: 1234 },
      { unit: "m", tare: 0, scaleCode: null },
      { unit: null, tare: 0, scaleCode: null },
    ]);
    // OpenKedai's own format stays strict: only kg, l, m or each.
    expect(plan.rows[3]?.errors.map((error) => error.key)).toEqual(["office.import.error.unit"]);
  });

  it("maps a workbook in Chinese with a sold by weight column", () => {
    const plan = planFile(
      makeXlsx([
        ["商品名称", "售价", "按重量出售", "皮重", "秤码"],
        ["虾", "12.90", "是", "0.020", "55"],
        ["面包", "6.50", "否", "", ""],
      ]),
      {},
      context(),
    );
    expect(plan.fileErrors).toEqual([]);
    expect(plan.rows.map(measureOf)).toEqual([
      { unit: "kg", tare: 20, scaleCode: 55 },
      { unit: null, tare: 0, scaleCode: null },
    ]);
  });
});
