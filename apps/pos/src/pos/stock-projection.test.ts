import { malaysia } from "@openkedai/country-my";
import { stockHistoryOf, stockLevels } from "@openkedai/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { receiveStock } from "./stock";
import { sell, track } from "./stock.testkit";
import { type Shop, startShop } from "./till.testkit";

let shop: Shop;
beforeEach(async () => {
  shop = await startShop("retail");
});
afterEach(() => shop.close());

describe("the device's stock projection (ADR 0040)", () => {
  it("is one per database, shared by every context opened on it", async () => {
    const again = (await loadPosContext(shop.open.db, shop.open.events, malaysia)) as PosContext;
    expect(again.stock).toBe(shop.ctx.stock);
  });

  it("keeps every sale's history when two contexts catch up at once", async () => {
    const other = (await loadPosContext(shop.open.db, shop.open.events, malaysia)) as PosContext;
    const water = await track(shop, "Air Mineral 500ml");
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: water.id, quantity: 100_000 }],
    });
    for (let sale = 0; sale < 12; sale++) {
      await sell(shop, [{ product: water, quantity: 1 }]);
      await Promise.all([
        shop.ctx.stock.catchUp(),
        other.stock.catchUp(),
        shop.ctx.stock.catchUp(),
      ]);
    }
    await Promise.all([shop.ctx.stock.catchUp(), other.stock.catchUp()]);
    expect((await stockLevels(shop.ctx.db, scopeOf(shop.ctx))).get(water.id)).toBe(88_000);
    const { rows } = await stockHistoryOf(shop.ctx.db, scopeOf(shop.ctx), water.id, {
      limit: 100,
    });
    expect(rows.filter((row) => row.kind === "sale")).toHaveLength(12);
    expect(rows).toHaveLength(13);
  });
});
