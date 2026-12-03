/** Stock across devices and the product import (ADR 0040). */
import { createStockProjector, loadCatalog, stockLevels } from "@openkedai/db";
import { describe, expect, it } from "vitest";
import { devices, pairedDevice, sellTee, shop } from "./stock.testkit";

describe("two devices selling the same item offline (ADR 0040)", () => {
  it("agree with the hub once synced, whichever syncs first", async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const { h, owner, product } = await shop();
      const tee = await product("T-shirt", { trackStock: true });
      await owner.post("/api/admin/stock/receive", {
        lines: [{ productId: tee, quantity: 10_000 }],
      });
      const tills = [await pairedDevice(h, owner), await pairedDevice(h, owner)];
      for (const till of tills) {
        till.device.connect(h.url, till.credentials);
        await till.device.engine.settled();
        await till.device.engine.stop();
      }
      // Both sell offline: 2 on the first, 3 on the second.
      for (const [index, till] of tills.entries()) {
        await sellTee(till.device, tee, `o${index}`, index + 2);
      }
      for (const index of order) {
        const till = tills[index] as (typeof tills)[number];
        till.device.connect(h.url, till.credentials);
        await till.device.engine.settled();
      }
      for (const till of tills) await till.device.engine.settled();
      const hub = (await owner.get("/api/admin/stock")).json.rows[0].onHand;
      expect(hub).toBe(5000);
      for (const till of tills) {
        await createStockProjector(till.device.open.db, till.device.open.events).catchUp();
        expect((await stockLevels(till.device.open.db, till.device.identity)).get(tee)).toBe(5000);
        expect(
          (await loadCatalog(till.device.open.db, till.device.identity)).products[0]?.trackStock,
        ).toBe(true);
      }
      for (const till of tills) await till.device.close();
      devices.splice(0);
    }
  });
});

describe("opening stock and costs through the product import", () => {
  it("counts stock once the products exist, saves costs on the hub, and an export imports back with nothing to count", async () => {
    const { owner } = await shop();
    const csv =
      "sku,name,price,tax_code,track_stock,stock,cost\r\nTEE,T-shirt,25,NT,yes,12,12.50\r\nMUG,Mug,10,NT,no,,\r\n";
    const preview = (await owner.post("/api/admin/products/import/preview", { csv })).json;
    expect(preview.summary).toMatchObject({ create: 2, stock: 1, cost: 1, error: 0 });
    const saved = await owner.post("/api/admin/products/import", {
      csv,
      fingerprint: preview.fingerprint,
    });
    expect(saved.json).toMatchObject({ created: 2, stockCounted: 1 });
    const page = (await owner.get("/api/admin/stock")).json;
    expect(page.rows).toEqual([
      expect.objectContaining({ name: "T-shirt", onHand: 12_000, cost: 1250, value: 15_000 }),
    ]);
    const tee = page.rows[0].productId;
    const history = (await owner.get(`/api/admin/stock/products/${tee}/movements`)).json.rows;
    expect(history).toMatchObject([{ kind: "counted", delta: 12_000, reason: "import" }]);

    const exported = (await owner.get("/api/admin/products/export.csv")).text;
    const again = (await owner.post("/api/admin/products/import/preview", { csv: exported })).json;
    expect(again.summary).toMatchObject({ unchanged: 2, stock: 0, cost: 0, error: 0 });
    const noop = await owner.post("/api/admin/products/import", {
      csv: exported,
      fingerprint: again.fingerprint,
    });
    expect(noop.json).toMatchObject({ unchanged: 2, stockCounted: 0 });
  });
});
