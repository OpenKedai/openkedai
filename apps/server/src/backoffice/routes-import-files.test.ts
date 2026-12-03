import { afterEach, describe, expect, it } from "vitest";
import { startHub } from "../hub/hub.testkit";
import { browser, wizard } from "./backoffice.testkit";
import { LOYVERSE } from "./import/fixtures.testkit";
import { makeXlsx, makeZip } from "./import/xlsx.testkit";
import { MAX_FILE_BYTES } from "./routes-import";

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

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

describe("importing other systems' files (ADR 0038)", () => {
  it("previews and saves an Excel file, the options travelling with the fingerprint", async () => {
    const { owner } = await shop();
    const file = base64(
      makeXlsx([
        ["Nama", "Harga", "Kod Bar", "Stok"],
        ["Milo 1kg", 29.9, 9556001234568, 12],
        ["Gula 1kg", "RM 3.20", "", 40],
      ]),
    );
    const preview = await owner.post("/api/admin/products/import/preview", { file });
    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({
      file: { kind: "xlsx" },
      source: { id: "other", detected: "other" },
      summary: { create: 2, error: 0 },
      later: ["Stok"],
      options: { source: "other", mapping: ["name", "price", "barcodes", "stock"] },
    });
    const { fingerprint, options } = preview.json;
    // Saving with another mapping than the one previewed is refused like a changed menu.
    const remapped = await owner.post("/api/admin/products/import", {
      file,
      options: { ...options, mapping: ["name", "price", "", "stock"] },
      fingerprint,
    });
    expect(remapped.status).toBe(409);
    const saved = await owner.post("/api/admin/products/import", { file, options, fingerprint });
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({ created: 2, updated: 0 });
    const menu = (await owner.get("/api/admin/menu")).json.products;
    expect(menu.map((p: { name: string; price: number }) => [p.name, p.price])).toEqual([
      ["Milo 1kg", 2990],
      ["Gula 1kg", 320],
    ]);
  });

  it("recognises another system's export sent as bytes, and saves its variants", async () => {
    const { owner } = await shop();
    const file = base64(Buffer.from(`﻿${LOYVERSE}`, "utf8"));
    const preview = await owner.post("/api/admin/products/import/preview", { file });
    expect(preview.json.source).toEqual({
      id: "loyverse",
      detected: "loyverse",
      evidence: "sample",
    });
    const saved = await owner.post("/api/admin/products/import", {
      file,
      options: preview.json.options,
      fingerprint: preview.json.fingerprint,
    });
    expect(saved.json).toMatchObject({ created: 3, categoriesCreated: 2 });
    const again = await owner.post("/api/admin/products/import/preview", {
      file,
      options: preview.json.options,
    });
    // Matched by SKU the second time: nothing to change.
    expect(again.json.summary).toMatchObject({ create: 0, unchanged: 3 });
  });

  it("refuses a 50 MB upload, a file over 2 MB, a zip bomb, and two files at once", async () => {
    const { h, owner } = await shop();
    const huge = await fetch(`${h.url}/api/admin/products/import/preview`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: owner.cookie,
        "x-openkedai-api": "2",
      },
      body: JSON.stringify({ file: "A".repeat(50 * 1024 * 1024) }),
    });
    expect(huge.status).toBe(413);
    const over = await owner.post("/api/admin/products/import/preview", {
      file: base64(Buffer.alloc(MAX_FILE_BYTES + 3, 0x41)),
    });
    expect(over.status).toBe(413);
    const bomb = makeZip([
      { name: "xl/workbook.xml", data: "<workbook/>" },
      { name: "xl/worksheets/sheet1.xml", data: "<x/>".padEnd(60 * 1024 * 1024, " ") },
    ]);
    expect(bomb.length).toBeLessThan(MAX_FILE_BYTES);
    const refused = await owner.post("/api/admin/products/import/preview", { file: base64(bomb) });
    expect(refused.status).toBe(200);
    expect(refused.json.fileErrors).toEqual([{ key: "office.import.error.xlsxSize" }]);
    const both = await owner.post("/api/admin/products/import/preview", {
      csv: "name\nKopi\n",
      file: base64(Buffer.from("name\nKopi\n")),
    });
    expect(both.status).toBe(400);
    const unknown = await owner.post("/api/admin/products/import/preview", {
      csv: "name\nKopi\n",
      options: { source: "made-up-pos" },
    });
    expect(unknown.status).toBe(400);
  });
});
