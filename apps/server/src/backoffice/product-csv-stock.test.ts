/** The product import's stock columns (ADR 0040). */
import { newProductDefaults } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { describe, expect, it } from "vitest";
import { type ImportContext, type ProductState, planImport, planRows } from "./product-csv";
import { exportProductsCsv } from "./product-csv-export";

const tee: ProductState = {
  id: "p-tee",
  name: "T-shirt",
  price: 2500,
  taxCode: "NT",
  categoryId: null,
  sku: "TEE",
  barcodes: [],
  openPrice: false,
  serviceCharge: false,
  sendToKitchen: false,
  trackStock: true,
  lowStock: 5000,
  parentId: null,
  variantLabel: null,
};
const red: ProductState = {
  ...tee,
  id: "p-red",
  name: "T-shirt red",
  sku: "TEE-RED",
  parentId: "p-tee",
  variantLabel: "Red",
};
const rice: ProductState = {
  ...tee,
  id: "p-rice",
  name: "Rice",
  sku: "RICE",
  unit: "kg",
  trackStock: false,
  lowStock: null,
};

const context = (overrides: Partial<ImportContext> = {}): ImportContext => ({
  pack: malaysia,
  defaults: newProductDefaults(malaysia, "retail"),
  products: [tee, red, rice],
  archivedCount: 0,
  barcodeRows: 0,
  categories: [],
  onHand: new Map([
    ["p-tee", 0],
    ["p-red", 4000],
    ["p-rice", -1500],
  ]),
  costs: new Map([["p-red", 1250]]),
  ...overrides,
});
const lines = (...rows: string[]) => `${rows.join("\r\n")}\r\n`;
const errorsOf = (plan: ReturnType<typeof planImport>) =>
  plan.rows.map((row) => row.errors.map((error) => error.key.replace("office.import.error.", "")));

describe("the import's stock columns", () => {
  it("reads tracking, low stock, opening stock and cost in the item's unit", () => {
    const plan = planImport(
      lines(
        "sku,name,price,unit,track_stock,low_stock,stock,cost",
        "TEE,T-shirt,25,,yes,4,12,12.50",
        "RICE,Rice,25,kg,yes,0.500,2.250,3.20",
        "NEW,Mug,10,,yes,none,3,",
      ),
      context(),
    );
    expect(errorsOf(plan)).toEqual([[], [], []]);
    expect(
      plan.rows.map((row) => [row.action, row.values.trackStock, row.values.lowStock]),
    ).toEqual([
      ["update", true, 4000],
      ["update", true, 500],
      ["create", true, null],
    ]);
    expect(plan.rows.map((row) => [row.stock, row.cost])).toEqual([
      [{ counted: 12_000, expected: 0 }, 1250],
      [{ counted: 2250, expected: -1500 }, 320],
      [{ counted: 3000, expected: 0 }, undefined],
    ]);
    expect(plan.summary).toMatchObject({ stock: 3, cost: 2 });
  });

  it("refuses stock for an item that doesn't track it, and bad numbers", () => {
    const plan = planImport(
      lines(
        "sku,name,price,track_stock,low_stock,stock,cost,variant_label",
        "RICE,Rice,25,,,2,,",
        "TEE,T-shirt,25,maybe,-1,-3,abc,",
        `NEW,Mug,10,,,,,${"x".repeat(61)}`,
      ),
      context(),
    );
    expect(errorsOf(plan)).toEqual([
      ["stockUntracked"],
      ["boolean", "lowStock", "stock", "cost"],
      ["variantLabel"],
    ]);
  });

  it("leaves stock alone when it says what is on hand, even below zero", () => {
    const plan = planImport(
      lines("sku,name,price,stock", "RICE,Rice,25,-1.500", "TEE,T-shirt,25,0"),
      context(),
    );
    expect(errorsOf(plan)).toEqual([[], []]);
    expect(plan.rows.map((row) => row.stock)).toEqual([undefined, undefined]);
    expect(plan.summary.stock).toBe(0);
  });

  it("finds a parent by id or SKU, in the catalog or the file, one level only", () => {
    const plan = planImport(
      lines(
        "sku,name,price,parent,variant_label",
        "MUG,Mug,10,,",
        "MUG-B,Mug blue,10,mug,Blue",
        "TEE-L,T-shirt L,25,p-tee,L",
        "TEE-X,T-shirt X,25,TEE-RED,X",
        "TEE,T-shirt,25,MUG,",
        "TEE-RED,T-shirt red,25,none,none",
        "SELF,Self,1,SELF,",
        "GONE,Gone,1,NOPE,",
      ),
      context(),
    );
    // TEE-L's parent becomes a variant of MUG on line 6, and TEE has variants: both refused.
    // TEE-RED stops being a variant on line 7, so it may take TEE-X.
    expect(errorsOf(plan)).toEqual([
      [],
      [],
      ["parent"],
      [],
      ["parent"],
      [],
      ["parent"],
      ["parent"],
    ]);
    expect(plan.rows[1]?.values).toMatchObject({ parentId: "line:2", variantLabel: "Blue" });
    expect(plan.rows[2]?.values.parentId).toBe("p-tee");
    expect(plan.rows[5]?.values).toMatchObject({ parentId: null, variantLabel: null });
  });

  it("takes stock and cost from another system's file, switching tracking on", () => {
    const plan = planRows(
      [
        { line: 2, cells: { name: "Mug", price: "10" }, later: { cost: 450, stock: "7" } },
        { line: 3, cells: { name: "Cup", price: "10" }, later: { cost: null, stock: null } },
      ],
      context(),
      { decimalComma: false },
    );
    expect(plan.rows.map((row) => [row.values.trackStock, row.stock, row.cost])).toEqual([
      [true, { counted: 7000, expected: 0 }, 450],
      [false, undefined, undefined],
    ]);
  });

  it("exports on hand, costs and variants so the file imports back with nothing to do", () => {
    const products = [tee, red, rice];
    const text = exportProductsCsv(products, [], malaysia, {
      onHand: context().onHand,
      costs: context().costs,
    });
    expect(text.split("\r\n").slice(1, 4)).toEqual([
      "p-tee,T-shirt,,25.00,NT,TEE,,no,no,no,,,,yes,5,0,,,",
      "p-red,T-shirt red,,25.00,NT,TEE-RED,,no,no,no,,,,yes,5,4,12.50,p-tee,Red",
      "p-rice,Rice,,25.00,NT,RICE,,no,no,no,kg,,,no,,,,,",
    ]);
    const plan = planImport(text, context());
    expect(errorsOf(plan)).toEqual([[], [], []]);
    expect(plan.rows.map((row) => row.action)).toEqual(["unchanged", "unchanged", "unchanged"]);
    expect(plan.summary).toMatchObject({ stock: 0, cost: 0 });
    // A negative level is exported as a number a spreadsheet reads, and reads back as itself.
    const negative = exportProductsCsv([{ ...rice, trackStock: true }], [], malaysia, {
      onHand: context().onHand,
    });
    expect(negative.split("\r\n")[1]).toContain(",yes,,-1.500,");
    expect(
      planImport(negative, context({ products: [{ ...rice, trackStock: true }] })).summary,
    ).toMatchObject({
      unchanged: 1,
      stock: 0,
    });
  });
});
