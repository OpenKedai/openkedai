import { gs1CheckDigit, normalizeCode } from "@openkedai/core";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { productBarcodes, products } from "../schema";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  archive,
  barcodeRowId,
  duplicateSkus,
  findCodeConflicts,
  getBarcodeRows,
  loadCatalog,
  saveProduct,
  seedSampleMenu,
} from "./index";
import { SAMPLE_BARCODES } from "./sample-menu";

const scope = { tenantId: "t1", outletId: "kl1" };
let open: OpenDatabase;

beforeEach(async () => {
  open = await openDatabase(":memory:");
});
afterEach(() => open.close());

const milo = { categoryId: null, name: "Milo 1kg", price: 2990, taxCode: "NT" };

describe("product codes (ADR 0038)", () => {
  it("saves a SKU, barcodes and open price, and loads the codes sorted", async () => {
    const id = await saveProduct(open.db, scope, {
      ...milo,
      sku: "MILO-1KG",
      barcodes: ["9556001234567", "0036000291452"],
      openPrice: true,
    });
    const [product] = (await loadCatalog(open.db, scope)).products;
    expect(product).toMatchObject({
      id,
      sku: "MILO-1KG",
      openPrice: true,
      barcodes: ["0036000291452", "9556001234567"],
    });
    expect(barcodeRowId("kl1", "9556001234567")).toBe("kl1:9556001234567");
    const rows = await getBarcodeRows(open.db, ["kl1:9556001234567", "kl1:missing"]);
    expect(rows.map((row) => [row.code, row.productId])).toEqual([["9556001234567", id]]);
  });

  it("replaces the set of codes: new ones added, missing ones archived, a returning one revived", async () => {
    const id = await saveProduct(open.db, scope, { ...milo, barcodes: ["A1", "B2"] });
    await saveProduct(open.db, scope, { ...milo, id, barcodes: ["B2", "C3"] });
    expect((await loadCatalog(open.db, scope)).products[0]?.barcodes).toEqual(["B2", "C3"]);
    await saveProduct(open.db, scope, { ...milo, id, barcodes: ["A1"] });
    expect((await loadCatalog(open.db, scope)).products[0]?.barcodes).toEqual(["A1"]);
    // Leaving barcodes out keeps them.
    await saveProduct(open.db, scope, { ...milo, id, name: "Milo 1 kg" });
    expect((await loadCatalog(open.db, scope)).products[0]?.barcodes).toEqual(["A1"]);
    const rows = await open.db.select().from(productBarcodes);
    expect(rows.find((row) => row.code === "A1")).toMatchObject({ version: 3, archivedAt: null });
    expect(rows.find((row) => row.code === "B2")?.archivedAt).not.toBeNull();
  });

  it("finds barcodes and SKUs held by another active product, SKUs without case", async () => {
    const miloId = await saveProduct(open.db, scope, {
      ...milo,
      sku: "milo-1kg",
      barcodes: ["A1"],
    });
    const conflicts = await findCodeConflicts(open.db, scope, {
      sku: "MILO-1KG",
      barcodes: ["A1", "Z9"],
    });
    expect(conflicts).toEqual([
      { kind: "sku", code: "MILO-1KG", productId: miloId, productName: "Milo 1kg" },
      { kind: "barcode", code: "A1", productId: miloId, productName: "Milo 1kg" },
    ]);
    // The product's own codes are not a conflict.
    expect(
      await findCodeConflicts(open.db, scope, {
        productId: miloId,
        sku: "MILO-1KG",
        barcodes: ["A1"],
      }),
    ).toEqual([]);
    // Another outlet's codes are not either.
    expect(
      await findCodeConflicts(
        open.db,
        { ...scope, outletId: "kl2" },
        { sku: "milo-1kg", barcodes: ["A1"] },
      ),
    ).toEqual([]);
    expect(await findCodeConflicts(open.db, scope, { sku: null, barcodes: [] })).toEqual([]);
  });

  it("lists SKUs two active products share, as two offline devices can make", async () => {
    await saveProduct(open.db, scope, { ...milo, sku: "m1" });
    await saveProduct(open.db, scope, { ...milo, name: "Milo 2kg", sku: "M1" });
    await saveProduct(open.db, scope, { ...milo, name: "Other", sku: "X" });
    await saveProduct(open.db, scope, { ...milo, name: "No SKU" });
    expect(await duplicateSkus(open.db, scope)).toEqual(["M1"]);
  });

  it("compares SKUs beyond ASCII without case, as core's skuKey does", async () => {
    // SQLite's upper() folds ASCII only: "café" would not meet "CAFÉ" (nor itself, upper-cased).
    const id = await saveProduct(open.db, scope, { ...milo, name: "Kopi", sku: "café-1" });
    for (const sku of ["café-1", "CAFÉ-1"]) {
      expect(await findCodeConflicts(open.db, scope, { sku, barcodes: [] })).toEqual([
        { kind: "sku", code: sku, productId: id, productName: "Kopi" },
      ]);
    }
    await saveProduct(open.db, scope, { ...milo, name: "Kopi O", sku: "CAFÉ-1" });
    expect(await duplicateSkus(open.db, scope)).toEqual(["CAFÉ-1"]);
  });

  it("frees the codes of an archived product, and ignores archived codes", async () => {
    const miloId = await saveProduct(open.db, scope, {
      ...milo,
      sku: "M1",
      barcodes: ["A1", "B2"],
    });
    await saveProduct(open.db, scope, { ...milo, id: miloId, barcodes: ["A1"] });
    expect(await findCodeConflicts(open.db, scope, { barcodes: ["B2"] })).toEqual([]);
    await archive(open.db, scope, products, [miloId]);
    expect(await findCodeConflicts(open.db, scope, { sku: "m1", barcodes: ["A1"] })).toEqual([]);
    const rows = await open.db.select().from(productBarcodes);
    expect(rows.every((row) => row.archivedAt !== null)).toBe(true);
    // Another product can take the freed code: the same row, rewritten.
    const otherId = await saveProduct(open.db, scope, {
      ...milo,
      name: "Milo 2kg",
      barcodes: ["A1"],
    });
    const [row] = await open.db
      .select()
      .from(productBarcodes)
      .where(eq(productBarcodes.code, "A1"));
    expect(row).toMatchObject({ productId: otherId, archivedAt: null });
  });
});

describe("the retail sample goods", () => {
  it("seeds goods with valid in-store barcodes, NT, no kitchen and one open price item", async () => {
    await seedSampleMenu(open.db, scope, "retail");
    const { products: goods } = await loadCatalog(open.db, scope);
    expect(goods).toHaveLength(6);
    for (const code of SAMPLE_BARCODES) {
      expect(code).toMatch(/^04\d{11}$/);
      expect(Number(code.at(-1))).toBe(gs1CheckDigit(code.slice(0, -1)));
      expect(normalizeCode(code)).toEqual({ ok: true, code });
    }
    expect(goods.flatMap((p) => p.barcodes).sort()).toEqual([...SAMPLE_BARCODES]);
    expect(goods.every((p) => p.taxCode === "NT" && !p.serviceCharge && !p.sendToKitchen)).toBe(
      true,
    );
    expect(goods.filter((p) => p.openPrice).map((p) => p.name)).toEqual(["Sayur-sayuran"]);
  });

  it("still seeds the café menu by default", async () => {
    await seedSampleMenu(open.db, scope);
    const { products: menu } = await loadCatalog(open.db, scope);
    expect(menu.find((p) => p.name === "Nasi Lemak")).toMatchObject({
      sendToKitchen: true,
      barcodes: [],
      sku: null,
      openPrice: false,
    });
  });
});
