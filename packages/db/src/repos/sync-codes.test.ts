import { gs1CheckDigit } from "@openkedai/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  applyCatalogRows,
  type CatalogRows,
  createOutlet,
  EMPTY_CATALOG_ROWS,
  exportCatalogRows,
  loadCatalog,
  saveCategory,
  saveProduct,
} from "./index";

const scope = { tenantId: "t1", outletId: "kl1" };
const code = `955600123456${gs1CheckDigit("955600123456")}`;
let hub: OpenDatabase;
let first: OpenDatabase;
let second: OpenDatabase;

beforeEach(async () => {
  [hub, first, second] = await Promise.all([
    openDatabase(":memory:"),
    openDatabase(":memory:"),
    openDatabase(":memory:"),
  ]);
  await createOutlet(hub.db, {
    id: "kl1",
    tenantId: "t1",
    code: "KL1",
    name: "Kedai",
    country: "MY",
  });
  const snapshot = await exportCatalogRows(hub.db, "t1");
  await applyCatalogRows(first.db, snapshot, "device");
  await applyCatalogRows(second.db, snapshot, "device");
});
afterEach(() => {
  for (const open of [hub, first, second]) open.close();
});

const product = (name: string, barcodes: string[]) => ({
  categoryId: null,
  name,
  price: 1000,
  taxCode: "NT",
  barcodes,
});

describe("barcode sync (ADR 0038)", () => {
  it("gives a code two offline devices both used to the first product to reach the hub", async () => {
    const since = new Date().toISOString();
    await new Promise((resolve) => setTimeout(resolve, 2));
    const miloId = await saveProduct(first.db, scope, product("Milo 1kg", [code]));
    const horlicksId = await saveProduct(second.db, scope, product("Horlicks 1kg", [code]));

    const fromFirst = await applyCatalogRows(
      hub.db,
      await exportCatalogRows(first.db, "t1", since),
      "hub",
    );
    expect(fromFirst.stale).toEqual([]);
    const fromSecond = await applyCatalogRows(
      hub.db,
      await exportCatalogRows(second.db, "t1", since),
      "hub",
    );
    // The second device is told: its barcode row is stale, the hub keeps the first's.
    expect(fromSecond.stale).toEqual([{ table: "barcodes", id: `kl1:${code}` }]);

    const snapshot = await exportCatalogRows(hub.db, "t1");
    for (const device of [first, second]) {
      await applyCatalogRows(device.db, snapshot, "device");
      const catalog = await loadCatalog(device.db, scope);
      const codes = Object.fromEntries(catalog.products.map((p) => [p.id, p.barcodes]));
      expect(codes).toEqual({ [miloId]: [code], [horlicksId]: [] });
    }
  });

  it("applies nothing when a device pulls the same catalog again", async () => {
    const categoryId = await saveCategory(hub.db, scope, { name: "Drinks" });
    await saveProduct(hub.db, scope, { ...product("Milo 1kg", [code]), categoryId, sku: "M1" });
    const snapshot = await exportCatalogRows(hub.db, "t1");
    expect((await applyCatalogRows(first.db, snapshot, "device")).applied).toBe(3);
    expect(await applyCatalogRows(first.db, snapshot, "device")).toEqual({ applied: 0, stale: [] });
    // An edit on the hub with a new version is taken.
    await saveProduct(hub.db, scope, {
      ...product("Milo 1 kg", [code]),
      id: snapshot.products[0]?.id,
      categoryId,
    });
    const next = await exportCatalogRows(hub.db, "t1");
    expect((await applyCatalogRows(first.db, next, "device")).applied).toBe(1);
  });

  it("refuses a barcode row whose product isn't stored, without failing the sync", async () => {
    const rows: CatalogRows = {
      ...EMPTY_CATALOG_ROWS,
      barcodes: [
        {
          id: `kl1:${code}`,
          ...scope,
          productId: "missing",
          code,
          version: 1,
          updatedAt: new Date().toISOString(),
          archivedAt: null,
        },
      ],
    };
    expect(await applyCatalogRows(hub.db, rows, "hub")).toEqual({
      applied: 0,
      stale: [{ table: "barcodes", id: `kl1:${code}` }],
    });
  });

  it("round-trips a 10,000-product catalog with a SKU and a barcode each", async () => {
    const at = new Date().toISOString();
    const products = Array.from({ length: 10_000 }, (_, index) => ({
      id: `p${index}`,
      ...scope,
      categoryId: null,
      name: `Product ${index}`,
      price: 100 + index,
      taxCode: "NT",
      serviceCharge: false,
      sendToKitchen: false,
      sortOrder: 0,
      sku: `SKU-${index}`,
      openPrice: false,
      unit: null,
      tare: 0,
      scaleCode: null,
      trackStock: false,
      lowStock: null,
      parentId: null,
      variantLabel: null,
      version: 1,
      updatedAt: at,
      archivedAt: null,
      modifierGroupIds: [],
    }));
    const barcodes = products.map((p, index) => {
      const digits = `0401${String(index).padStart(8, "0")}`;
      const barcode = `${digits}${gs1CheckDigit(digits)}`;
      return {
        id: `kl1:${barcode}`,
        ...scope,
        productId: p.id,
        code: barcode,
        version: 1,
        updatedAt: at,
        archivedAt: null,
      };
    });
    const rows = { ...EMPTY_CATALOG_ROWS, products, barcodes };
    expect((await applyCatalogRows(hub.db, rows, "hub")).applied).toBe(20_000);
    const back = await exportCatalogRows(hub.db, "t1");
    expect(back.products).toHaveLength(10_000);
    expect(back.barcodes).toHaveLength(10_000);
    const catalog = await loadCatalog(hub.db, scope);
    expect(catalog.products.find((p) => p.id === "p9999")?.barcodes).toEqual([
      barcodes[9999]?.code,
    ]);
  }, 60_000);
});
