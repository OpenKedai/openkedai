import { createHubClient } from "@openkedai/api-client";
import { gs1CheckDigit, newProductDefaults } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { loadCatalog } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { startHub } from "../hub/hub.testkit";
import { browser, wizard } from "./backoffice.testkit";
import { planImport } from "./product-csv";
import { saveImport } from "./product-import-save";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
afterEach(async () => {
  for (const hub of hubs.splice(0)) await hub.app.close();
});

async function shop() {
  const h = await startHub();
  hubs.push(h);
  const owner = browser(h.url);
  expect((await owner.post("/api/setup", { ...wizard(), sampleMenu: false })).status).toBe(200);
  return { h, owner };
}

/** A generated menu: names in English, Malay and Chinese, a SKU and an EAN-13 each. */
function generated(count: number): string {
  const names = [
    "Mineral water",
    "Air mineral",
    "矿泉水",
    "Biskut kelapa",
    "Instant noodles",
    "白米",
  ];
  const rows = Array.from({ length: count }, (_, index) => {
    const digits = `0402${String(index).padStart(8, "0")}`;
    const code = `${digits}${gs1CheckDigit(digits)}`;
    const name = `${names[index % names.length]} ${index}`;
    return `${name},Aisle ${index % 40},${(index % 50) + 1}.90,NT,SKU-${index},${code}`;
  });
  return `name,category,price,tax_code,sku,barcodes\r\n${rows.join("\r\n")}\r\n`;
}

describe("product import (ADR 0038)", () => {
  it("previews each row's errors, and refuses to save a file with any", async () => {
    const { owner } = await shop();
    const csv = "name,price,barcodes\r\nKopi O,2.20,\r\nBad,1.234,\r\nCode,1,4006381333932\r\n";
    const preview = await owner.post("/api/admin/products/import/preview", { csv });
    expect(preview.status).toBe(200);
    expect(preview.json.summary).toEqual({
      create: 1,
      update: 0,
      unchanged: 0,
      error: 2,
      newCategories: [],
      stock: 0,
      cost: 0,
    });
    expect(preview.json.rows[2]).toMatchObject({
      line: 4,
      action: "error",
      errors: [{ column: "barcodes", key: "office.import.error.barcode" }],
    });
    expect(preview.json.fingerprint).toMatch(/^[0-9a-f]{64}:\d+$/);
    const commit = await owner.post("/api/admin/products/import", {
      csv,
      fingerprint: preview.json.fingerprint,
    });
    expect(commit.status).toBe(400);
    expect(commit.json.error).toMatch(/errors/);
    expect((await owner.get("/api/admin/menu")).json.products).toEqual([]);
  });

  it("refuses to save when the menu changed after the preview, or the file differs", async () => {
    const { owner } = await shop();
    const csv = "name,price\r\nKopi O,2.20\r\n";
    const { fingerprint } = (await owner.post("/api/admin/products/import/preview", { csv })).json;
    expect(
      (await owner.post("/api/admin/products/import", { csv: `${csv}Teh,2\r\n`, fingerprint }))
        .status,
    ).toBe(409);
    await owner.post("/api/admin/products", {
      categoryId: null,
      name: "Teh",
      price: 200,
      taxCode: "SR6",
    });
    const changed = await owner.post("/api/admin/products/import", { csv, fingerprint });
    expect(changed.status).toBe(409);
    expect(changed.json.error).toMatch(/menu changed/);
  });

  it("imports 2,000 products that reach devices, and exports a file that imports unchanged", {
    timeout: 60_000,
  }, async () => {
    const { h, owner } = await shop();
    const csv = generated(2000);
    const preview = await owner.post("/api/admin/products/import/preview", { csv });
    expect(preview.json.summary).toMatchObject({ create: 2000, error: 0 });
    expect(preview.json.summary.newCategories).toHaveLength(40);
    const saved = await owner.post("/api/admin/products/import", {
      csv,
      fingerprint: preview.json.fingerprint,
    });
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({ created: 2000, updated: 0, categoriesCreated: 40 });

    const pairing = await owner.post("/api/admin/pairing");
    const device = await createHubClient({ baseUrl: h.url }).pair({
      code: pairing.json.code,
      deviceName: "Till",
    });
    const snapshot = await createHubClient({ baseUrl: h.url, token: device.deviceToken }).catalog();
    // Pairing the till moved the revision on too.
    expect(snapshot.revision).toBeGreaterThan(saved.json.revision);
    expect(snapshot.rows.products).toHaveLength(2000);
    expect(snapshot.rows.barcodes).toHaveLength(2000);
    expect(snapshot.rows.products.find((p) => p.sku === "SKU-2")).toMatchObject({
      name: "矿泉水 2",
      price: 390,
      serviceCharge: true,
    });

    const exported = await owner.get("/api/admin/products/export.csv");
    expect(exported.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(exported.headers.get("content-disposition")).toBe(
      'attachment; filename="products-K1.csv"',
    );
    expect(exported.text.replace(/^\uFEFF/, "").startsWith("id,name,category,price")).toBe(true);
    const raw = await fetch(`${h.url}/api/admin/products/export.csv`, {
      headers: { cookie: owner.cookie, "x-openkedai-api": "2" },
    });
    expect([...new Uint8Array(await raw.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const again = await owner.post("/api/admin/products/import/preview", { csv: exported.text });
    expect(again.json.summary).toEqual({
      create: 0,
      update: 0,
      unchanged: 2000,
      error: 0,
      newCategories: [],
      stock: 0,
      cost: 0,
    });
    const noop = await owner.post("/api/admin/products/import", {
      csv: exported.text,
      fingerprint: again.json.fingerprint,
    });
    expect(noop.json).toEqual({
      created: 0,
      updated: 0,
      unchanged: 2000,
      categoriesCreated: 0,
      revision: snapshot.revision,
      stockCounted: 0,
    });
  });

  it("refuses a file over the size limit", async () => {
    const { owner } = await shop();
    const big = await owner.post("/api/admin/products/import/preview", {
      csv: "x".repeat(2_000_001),
    });
    expect(big.status).toBe(413);
  });
});

describe("saving an import", () => {
  it("saves every row or none", async () => {
    const { db, close } = await openDatabase(":memory:");
    const scope = { tenantId: "t1", outletId: "kl1" };
    const plan = planImport("name,price,category\r\nA,1,New\r\nB,2,New\r\nC,3,\r\n", {
      pack: malaysia,
      defaults: newProductDefaults(malaysia, "restaurant"),
      products: [],
      archivedCount: 0,
      barcodeRows: 0,
      categories: [],
    });
    expect(() =>
      saveImport(db, scope, plan, [], 0, (index) => {
        if (index === 2) throw new Error("disk full");
      }),
    ).toThrow("disk full");
    expect(await loadCatalog(db, scope)).toMatchObject({ products: [], categories: [] });
    expect(saveImport(db, scope, plan, [], 0)).toEqual({
      created: 3,
      updated: 0,
      unchanged: 0,
      categoriesCreated: 1,
    });
    const catalog = await loadCatalog(db, scope);
    expect(catalog.products.map((p) => [p.name, p.sortOrder, p.categoryId !== null])).toEqual([
      ["A", 0, true],
      ["B", 1, true],
      ["C", 2, false],
    ]);
    const bad = planImport("name\r\nNo price\r\n", {
      pack: malaysia,
      defaults: newProductDefaults(malaysia, "restaurant"),
      products: [],
      archivedCount: 0,
      barcodeRows: 0,
      categories: [],
    });
    expect(() => saveImport(db, scope, bad, [], 0)).toThrow(/errors/);
    close();
  });
});
