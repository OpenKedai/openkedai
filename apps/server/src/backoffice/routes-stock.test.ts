/** The back office's stock API (ADR 0040). */
import { createStockProjector, stockLevels } from "@openkedai/db";
import { HUB_API_VERSION } from "@openkedai/sync";
import { describe, expect, it } from "vitest";
import { pairedDevice, shop } from "./stock.testkit";

describe("stock in the back office", () => {
  it("receives with a cost, values stock at the latest cost, and keeps cost off devices", async () => {
    const { h, owner, product } = await shop();
    const tee = await product("T-shirt", { trackStock: true, lowStock: 5000, sku: "TEE" });
    const rice = await product("Rice", { trackStock: true, unit: "kg" });
    await product("Kopi");
    const received = await owner.post("/api/admin/stock/receive", {
      lines: [
        { productId: tee, quantity: 12_000, cost: 1250 },
        { productId: rice, quantity: 2500 },
      ],
      supplier: "Kedai Borong",
      reference: "INV-9",
    });
    expect(received.status, JSON.stringify(received.json)).toBe(200);
    expect(received.json.eventId).toMatch(/^[0-9A-Z]{26}$/);

    const page = (await owner.get("/api/admin/stock")).json;
    expect(page.rows).toEqual([
      expect.objectContaining({
        productId: rice,
        onHand: 2500,
        unit: "kg",
        cost: null,
        value: null,
      }),
      expect.objectContaining({
        productId: tee,
        name: "T-shirt",
        sku: "TEE",
        onHand: 12_000,
        lowStock: 5000,
        state: "ok",
        cost: 1250,
        value: 15_000,
      }),
    ]);
    expect(page.totals).toEqual({
      products: 2,
      low: 0,
      negative: 0,
      value: 15_000,
      withoutCost: 1,
    });
    expect((await owner.get("/api/admin/menu")).json.products).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: tee, cost: 1250 })]),
    );

    // A device's catalog never has a cost: not in the answer, not in its database.
    const { device, credentials } = await pairedDevice(h, owner);
    const raw = await fetch(`${h.url}/api/catalog`, {
      headers: {
        authorization: `Bearer ${credentials.deviceToken}`,
        "x-openkedai-api": String(HUB_API_VERSION),
      },
    });
    const text = await raw.text();
    expect(raw.status).toBe(200);
    expect(text).toContain("T-shirt");
    expect(text).not.toMatch(/cost/i);
    expect(text).not.toContain("1250");
    device.connect(h.url, credentials);
    await device.engine.settled();
    const client = (device.open.db as unknown as { $client: import("better-sqlite3").Database })
      .$client;
    const tables = client.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
      name: string;
    }[];
    for (const { name } of tables) {
      const rows = JSON.stringify(client.prepare(`SELECT * FROM "${name}"`).all());
      expect(rows, name).not.toContain("1250");
    }
    // But the device gets the receipt and counts the same stock.
    const projector = createStockProjector(device.open.db, device.open.events);
    await projector.catchUp();
    expect(await stockLevels(device.open.db, device.identity)).toEqual(
      new Map([
        [tee, 12_000],
        [rice, 2500],
      ]),
    );
  });

  it("adjusts with a reason, refusing other without a note, unknown and untracked items", async () => {
    const { owner, product } = await shop();
    const tee = await product("T-shirt", { trackStock: true, lowStock: 5000 });
    const kopi = await product("Kopi");
    const adjust = (body: object) => owner.post("/api/admin/stock/adjust", body);
    expect(
      (await adjust({ lines: [{ productId: tee, delta: -2000 }], reason: "damaged" })).status,
    ).toBe(200);
    const other = await adjust({ lines: [{ productId: tee, delta: 1000 }], reason: "other" });
    expect(other.status).toBe(400);
    expect(other.json.error).toBe("Say why in a note when the reason is Other");
    expect(
      (await adjust({ lines: [{ productId: tee, delta: 1000 }], reason: "other", note: "Gift" }))
        .status,
    ).toBe(200);
    expect((await adjust({ lines: [{ productId: tee, delta: 1 }], reason: "melted" })).status).toBe(
      400,
    );
    expect((await adjust({ lines: [{ productId: tee, delta: 0 }], reason: "found" })).status).toBe(
      400,
    );
    const untracked = await adjust({ lines: [{ productId: kopi, delta: 1000 }], reason: "found" });
    expect(untracked.json.error).toBe("Kopi doesn't track stock: switch it on first");
    const unknown = await adjust({ lines: [{ productId: "nope", delta: 1000 }], reason: "found" });
    expect(unknown.status).toBe(400);
    expect(unknown.json.error).toBe("One of the items doesn't exist, was removed or has variants");

    const page = (await owner.get("/api/admin/stock?filter=low")).json;
    expect(
      page.rows.map((row: { onHand: number; state: string }) => [row.onHand, row.state]),
    ).toEqual([[-1000, "out"]]);
    expect((await owner.get("/api/admin/stock?filter=negative")).json.rows).toHaveLength(1);
    expect((await owner.get("/api/admin/stock?q=zzz")).json.rows).toHaveLength(0);

    const movements = (await owner.get(`/api/admin/stock/products/${tee}/movements?limit=1`)).json;
    expect(movements).toMatchObject({
      more: true,
      rows: [
        {
          kind: "adjusted",
          delta: 1000,
          reason: "other",
          note: "Gift",
          staffName: "Aminah",
          deviceName: null,
        },
      ],
    });
  });

  it("counts one by one and by CSV, with errors first, a stale preview refused, and devices not seen listed", async () => {
    const { h, owner, product } = await shop();
    const tee = await product("T-shirt", { trackStock: true, sku: "TEE" });
    const rice = await product("Rice", {
      trackStock: true,
      unit: "kg",
      barcodes: ["9556001234568"],
    });
    await product("Kopi", { sku: "KOPI" });
    const counts = await owner.post("/api/admin/stock/counts", {
      lines: [{ productId: tee, counted: 7000 }],
      source: "product",
    });
    expect(counts.json).toEqual({ takeId: expect.any(String), lines: 1 });

    await pairedDevice(h, owner); // paired, never seen
    const bad =
      "sku,barcode,name,counted\r\nTEE,,T-shirt,9\r\n,9556001234568,Rice,1.5kg\r\nKOPI,,Kopi,3\r\nNOPE,,,1\r\nTEE,,,2\r\n";
    const preview = (await owner.post("/api/admin/stock/count/preview", { csv: bad })).json;
    expect(preview.summary).toEqual({ rows: 5, changes: 1, unchanged: 0, error: 4 });
    const keys = preview.rows.map((row: { errors: { key: string }[] }) =>
      row.errors.map((e) => e.key),
    );
    expect(keys).toEqual([
      [],
      ["office.stock.error.counted"],
      ["office.stock.error.untracked"],
      ["office.stock.error.noProduct"],
      ["office.stock.error.duplicate"],
    ]);
    expect(preview.staleDevices).toEqual([{ name: "Till 1", lastSeenAt: null }]);
    const refused = await owner.post("/api/admin/stock/count", {
      csv: bad,
      fingerprint: preview.fingerprint,
    });
    expect(refused.status).toBe(400);

    const good = "sku,barcode,counted\r\nTEE,,9\r\n,9556001234568,1.5\r\n";
    const ok = (await owner.post("/api/admin/stock/count/preview", { csv: good })).json;
    expect(ok.summary).toEqual({ rows: 2, changes: 2, unchanged: 0, error: 0 });
    expect(ok.rows[0]).toMatchObject({
      productId: tee,
      counted: 9000,
      expected: 7000,
      difference: 2000,
    });
    // The menu changes between preview and commit: the preview is stale.
    await product("Teh");
    const stale = await owner.post("/api/admin/stock/count", {
      csv: good,
      fingerprint: ok.fingerprint,
    });
    expect(stale.status).toBe(409);
    const again = (await owner.post("/api/admin/stock/count/preview", { csv: good })).json;
    const saved = await owner.post("/api/admin/stock/count", {
      csv: good,
      fingerprint: again.fingerprint,
      note: "Monthly count",
    });
    expect(saved.json).toEqual({ takeId: expect.any(String), lines: 2 });
    const page = (await owner.get("/api/admin/stock")).json;
    expect(
      page.rows.map((row: { productId: string; onHand: number }) => [row.productId, row.onHand]),
    ).toEqual([
      [rice, 1500],
      [tee, 9000],
    ]);
    const history = (await owner.get(`/api/admin/stock/products/${tee}/movements`)).json.rows;
    expect(
      history.map((row: { kind: string; delta: number; reason: string }) => [
        row.kind,
        row.delta,
        row.reason,
      ]),
    ).toEqual([
      ["counted", 2000, "csv"],
      ["counted", 7000, "product"],
    ]);
    expect(history[0].note).toBe("Monthly count");

    const levels = await owner.get("/api/admin/stock/export.csv");
    expect(levels.headers.get("content-type")).toContain("text/csv");
    expect(levels.text.split("\r\n").slice(0, 3)).toEqual([
      "product_id,name,variant,sku,unit,on_hand,low_stock,state,cost,value",
      `${rice},Rice,,,kg,1.500,,ok,,`,
      `${tee},T-shirt,,TEE,,9,,ok,,`,
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const moves = await owner.get(`/api/admin/stock/movements.csv?from=2020-01-01&to=${today}`);
    expect(moves.text.split("\r\n")).toHaveLength(5);
    expect(moves.text).toContain(",counted,2,9,7,csv,Monthly count,,Aminah,");
    expect((await owner.get("/api/admin/stock/movements.csv?from=x&to=y")).status).toBe(400);
  });

  it("makes variants of an item, which is then left off the stock page and can't be counted", async () => {
    const { owner, product } = await shop();
    const tee = await product("T-shirt", { trackStock: true, sku: "TEE" });
    const made = await owner.post(`/api/admin/products/${tee}/variants`, {
      variants: [
        { label: "S", sku: "TEE-S" },
        { label: "L", price: 2900 },
      ],
    });
    expect(made.status, JSON.stringify(made.json)).toBe(200);
    const [small, large] = made.json.ids as string[];
    const menu = (await owner.get("/api/admin/menu")).json.products;
    expect(menu.find((p: { id: string }) => p.id === large)).toMatchObject({
      name: "T-shirt L",
      price: 2900,
      parentId: tee,
      variantLabel: "L",
      trackStock: true,
    });
    const page = (await owner.get("/api/admin/stock")).json;
    expect(
      page.rows.map((row: { productId: string; parentName: string }) => [
        row.productId,
        row.parentName,
      ]),
    ).toEqual([
      [large, "T-shirt"],
      [small, "T-shirt"],
    ]);
    const parent = await owner.post("/api/admin/stock/receive", {
      lines: [{ productId: tee, quantity: 1000 }],
    });
    expect(parent.status).toBe(400);
    const nested = await owner.post(`/api/admin/products/${small}/variants`, {
      variants: [{ label: "x" }],
    });
    expect(nested.json.error).toBe("A variant can't have variants of its own");
    const taken = await owner.post(`/api/admin/products/${tee}/variants`, {
      variants: [{ label: "M", sku: "tee-s" }],
    });
    expect(taken.status).toBe(409);
    const saveNested = await owner.post("/api/admin/products", {
      categoryId: null,
      name: "Odd",
      price: 100,
      taxCode: "NT",
      parentId: small,
    });
    expect(saveNested.json.error).toBe("A variant can't have variants of its own");
    const preview = (
      await owner.post("/api/admin/stock/count/preview", { csv: `id,counted\r\n${tee},3\r\n` })
    ).json;
    expect(preview.rows[0].errors[0].key).toBe("office.stock.error.variantParent");
  });
});
