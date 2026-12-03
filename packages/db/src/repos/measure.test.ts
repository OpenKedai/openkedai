/** Products sold by weight or length and the outlet's scale label rules (ADR 0039). */
import type { ScaleRule } from "@openkedai/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { products } from "../schema";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  applyCatalogRows,
  archive,
  createOutlet,
  duplicateScaleCodes,
  exportCatalogRows,
  findCodeConflicts,
  getOutlet,
  loadCatalog,
  saveProduct,
  seedSampleMenu,
  updateOutlet,
} from "./index";

const scope = { tenantId: "t1", outletId: "kl1" };
let open: OpenDatabase;

beforeEach(async () => {
  open = await openDatabase(":memory:");
});
afterEach(() => open.close());

const prawns = { categoryId: null, name: "Prawns", price: 1290, taxCode: "NT" };

describe("a product sold by weight", () => {
  it("saves its unit, tare and scale code, and keeps them when left out", async () => {
    const id = await saveProduct(open.db, scope, {
      ...prawns,
      unit: "kg",
      tare: 15,
      scaleCode: 1234,
    });
    const load = async () => (await loadCatalog(open.db, scope)).products[0];
    expect(await load()).toMatchObject({ id, unit: "kg", tare: 15, scaleCode: 1234 });

    await saveProduct(open.db, scope, { ...prawns, id, price: 1390 });
    expect(await load()).toMatchObject({ price: 1390, unit: "kg", tare: 15, scaleCode: 1234 });

    await saveProduct(open.db, scope, { ...prawns, id, unit: null, tare: 0, scaleCode: null });
    expect(await load()).toMatchObject({ unit: null, tare: 0, scaleCode: null });
  });

  it("is sold by the piece with no tare or scale code by default", async () => {
    await saveProduct(open.db, scope, prawns);
    expect((await loadCatalog(open.db, scope)).products[0]).toMatchObject({
      unit: null,
      tare: 0,
      scaleCode: null,
    });
  });

  it("can't have an open price, given now or already stored", async () => {
    await expect(
      saveProduct(open.db, scope, { ...prawns, unit: "kg", openPrice: true }),
    ).rejects.toThrow(RangeError);
    const weighed = await saveProduct(open.db, scope, { ...prawns, unit: "kg" });
    await expect(
      saveProduct(open.db, scope, { ...prawns, id: weighed, openPrice: true }),
    ).rejects.toThrow("can't be priced at the sale");
    const open1 = await saveProduct(open.db, scope, { ...prawns, name: "Veg", openPrice: true });
    await expect(saveProduct(open.db, scope, { ...prawns, id: open1, unit: "m" })).rejects.toThrow(
      RangeError,
    );
    // Turning both round at once is fine.
    await saveProduct(open.db, scope, { ...prawns, id: open1, unit: "m", openPrice: false });
  });

  it.each([
    [{ tare: -1 }],
    [{ tare: 1_000_001 }],
    [{ tare: 1.5 }],
    [{ scaleCode: 0 }],
    [{ scaleCode: 1_000_000 }],
    [{ scaleCode: 12.5 }],
  ])("refuses %j", async (change) => {
    await expect(saveProduct(open.db, scope, { ...prawns, unit: "kg", ...change })).rejects.toThrow(
      RangeError,
    );
  });
});

describe("scale codes", () => {
  it("are reported when another active product has one, and freed when it's archived", async () => {
    const a = await saveProduct(open.db, scope, { ...prawns, unit: "kg", scaleCode: 101 });
    const b = await saveProduct(open.db, scope, { ...prawns, name: "Beef", unit: "kg" });
    expect(
      await findCodeConflicts(open.db, scope, { productId: b, barcodes: [], scaleCode: 101 }),
    ).toEqual([{ kind: "scaleCode", code: "101", productId: a, productName: "Prawns" }]);
    expect(
      await findCodeConflicts(open.db, scope, { productId: a, barcodes: [], scaleCode: 101 }),
    ).toEqual([]);
    expect(await findCodeConflicts(open.db, scope, { barcodes: [], scaleCode: null })).toEqual([]);
    expect(
      await findCodeConflicts(
        open.db,
        { ...scope, outletId: "pj1" },
        { barcodes: [], scaleCode: 101 },
      ),
    ).toEqual([]);
    await archive(open.db, scope, products, [a]);
    expect(
      await findCodeConflicts(open.db, scope, { productId: b, barcodes: [], scaleCode: 101 }),
    ).toEqual([]);
  });

  it("lists the ones two active products share, as two offline devices can make", async () => {
    await saveProduct(open.db, scope, { ...prawns, scaleCode: 7 });
    await saveProduct(open.db, scope, { ...prawns, name: "B", scaleCode: 7 });
    await saveProduct(open.db, scope, { ...prawns, name: "C", scaleCode: 3 });
    await saveProduct(open.db, scope, { ...prawns, name: "D", scaleCode: 3 });
    await saveProduct(open.db, scope, { ...prawns, name: "E", scaleCode: 9 });
    expect(await duplicateScaleCodes(open.db, scope)).toEqual([3, 7]);
  });
});

describe("the outlet's scale label rules", () => {
  it("are none by default, saved as given and synced with the outlet", async () => {
    await createOutlet(open.db, {
      id: "kl1",
      tenantId: "t1",
      code: "KL1",
      name: "Kedai",
      country: "MY",
    });
    expect((await getOutlet(open.db, "kl1"))?.scaleBarcodes).toEqual([]);
    const rules: ScaleRule[] = [
      { prefix: "21", embedded: "price", layout: "PPIIIIIVVVVVC", decimals: 2 },
      { prefix: "22", embedded: "weight", layout: "PPIIIIIVVVVVC", decimals: 3 },
    ];
    await updateOutlet(open.db, "kl1", { scaleBarcodes: rules });
    expect((await getOutlet(open.db, "kl1"))?.scaleBarcodes).toEqual(rules);

    await saveProduct(open.db, scope, { ...prawns, unit: "kg", tare: 15, scaleCode: 1234 });
    const hub = await openDatabase(":memory:");
    await applyCatalogRows(hub.db, await exportCatalogRows(open.db, "t1"), "hub");
    expect((await getOutlet(hub.db, "kl1"))?.scaleBarcodes).toEqual(rules);
    expect((await loadCatalog(hub.db, scope)).products[0]).toMatchObject({
      unit: "kg",
      tare: 15,
      scaleCode: 1234,
    });
    hub.close();
  });
});

describe("the retail sample goods", () => {
  it("include bananas sold by the kilogram with scale code 101", async () => {
    await seedSampleMenu(open.db, scope, "retail");
    const { products: goods } = await loadCatalog(open.db, scope);
    expect(goods.find((p) => p.name === "Bananas")).toMatchObject({
      price: 590,
      unit: "kg",
      scaleCode: 101,
      openPrice: false,
      taxCode: "NT",
    });
  });
});
