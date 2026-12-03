/** The import's columns for items sold by weight or length (ADR 0039). */
import { newProductDefaults } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { describe, expect, it } from "vitest";
import { type ImportContext, type ProductState, planImport } from "./product-csv";
import { exportProductsCsv } from "./product-csv-export";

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
const bread: ProductState = {
  ...prawns,
  id: "p-bread",
  name: "Bread",
  price: 650,
  sku: "BREAD",
  unit: null,
  tare: 0,
  scaleCode: null,
};

const context = (overrides: Partial<ImportContext> = {}): ImportContext => ({
  pack: malaysia,
  defaults: newProductDefaults(malaysia, "retail"),
  products: [prawns, bread],
  archivedCount: 0,
  barcodeRows: 0,
  categories: [],
  ...overrides,
});
const lines = (...rows: string[]) => `${rows.join("\r\n")}\r\n`;
const errors = (plan: ReturnType<typeof planImport>) =>
  plan.rows.map((row) => row.errors.map(({ column, key, params }) => ({ column, key, params })));

describe("unit, tare and scale_code columns", () => {
  it("create items sold by weight, length or the piece, any case", () => {
    const plan = planImport(
      lines(
        "name,price,unit,tare,scale_code",
        "Beef,25.90,KG,0.015,0101",
        "Oil,8.00,l,,",
        "Fabric,8.00,m,1,7",
        "Cake,4.50,each,,",
        "Rice,3.00,,0,",
      ),
      context(),
    );
    expect(errors(plan)).toEqual([[], [], [], [], []]);
    expect(
      plan.rows.map(({ values: { unit, tare, scaleCode } }) => [unit, tare, scaleCode]),
    ).toEqual([
      ["kg", 15, 101],
      ["l", 0, null],
      ["m", 1000, 7],
      [null, 0, null],
      [null, 0, null],
    ]);
  });

  it("keep the stored values for empty cells on an update; each makes it a piece again", () => {
    const plan = planImport(
      lines("sku,name,unit,tare,scale_code", "PRAWN,Prawns,,,", "BREAD,Bread,kg,,"),
      context(),
    );
    expect(plan.rows.map((row) => row.action)).toEqual(["unchanged", "update"]);
    expect(plan.rows[1]?.values).toMatchObject({ unit: "kg", tare: 0, scaleCode: null });
    const back = planImport(lines("sku,name,unit,tare", "PRAWN,Prawns,each,0"), context());
    expect(back.rows[0]?.values).toMatchObject({ unit: null, tare: 0, scaleCode: 1234 });
    expect(back.rows[0]?.action).toBe("update");
  });

  it("refuse a unit, tare or scale code that isn't one", () => {
    const plan = planImport(
      lines(
        "name,price,unit,tare,scale_code",
        "A,1,g,,",
        "B,1,kg,0.0005,",
        "C,1,kg,-1,",
        "D,1,kg,,0",
        "E,1,kg,,1000000",
        "F,1,kg,,12a",
      ),
      context(),
    );
    expect(errors(plan)).toEqual([
      [{ column: "unit", key: "office.import.error.unit", params: { value: "g" } }],
      [{ column: "tare", key: "office.import.error.tare", params: { value: "0.0005" } }],
      [{ column: "tare", key: "office.import.error.tare", params: { value: "-1" } }],
      [
        {
          column: "scale_code",
          key: "office.import.error.scaleCode",
          params: { value: "0", max: 999_999 },
        },
      ],
      [
        {
          column: "scale_code",
          key: "office.import.error.scaleCode",
          params: { value: "1000000", max: 999_999 },
        },
      ],
      [
        {
          column: "scale_code",
          key: "office.import.error.scaleCode",
          params: { value: "12a", max: 999_999 },
        },
      ],
    ]);
  });

  it("refuse an item sold by weight priced at the sale, given or stored", () => {
    const plan = planImport(
      lines("sku,name,price,unit,open_price", ",Fish,10,kg,yes", "PRAWN,Prawns,,,yes"),
      context({ products: [prawns] }),
    );
    expect(errors(plan)).toEqual([
      [{ column: "unit", key: "office.import.error.measuredOpenPrice", params: undefined }],
      [{ column: "unit", key: "office.import.error.measuredOpenPrice", params: undefined }],
    ]);
  });

  it("refuse a scale code another item keeps, or on two rows", () => {
    const plan = planImport(
      lines("name,price,unit,scale_code", "Beef,25.90,kg,1234", "Lamb,30,kg,77", "Goat,30,kg,77"),
      context(),
    );
    expect(errors(plan)).toEqual([
      [
        {
          column: "scale_code",
          key: "office.import.error.scaleCodeTaken",
          params: { code: 1234, product: "Prawns" },
        },
      ],
      [],
      [
        {
          column: "scale_code",
          key: "office.import.error.scaleCodeTaken",
          params: { code: 77, product: "Lamb" },
        },
      ],
    ]);
    // Moving a code from one item to another in the same file is fine.
    const moved = planImport(
      lines("sku,name,scale_code", "BREAD,Bread,1234", "PRAWN,Prawns,99"),
      context(),
    );
    expect(errors(moved)).toEqual([[], []]);
  });

  it("export and import back with nothing to change", () => {
    const text = exportProductsCsv([prawns, bread], [], malaysia);
    expect(text.split("\r\n").slice(1, 3)).toEqual([
      "p-prawns,Prawns,,12.90,NT,PRAWN,,no,no,no,kg,0.015,1234,no,,,,,",
      "p-bread,Bread,,6.50,NT,BREAD,,no,no,no,,,,no,,,,,",
    ]);
    const plan = planImport(text, context());
    expect(plan.fileErrors).toEqual([]);
    expect(plan.rows.map((row) => row.action)).toEqual(["unchanged", "unchanged"]);
  });
});
