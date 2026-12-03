import { updateOutlet } from "@openkedai/db";
import { afterEach, describe, expect, it } from "vitest";
import { listOpenOrders } from "./orders";
import { priceCheck } from "./price-check";
import { RETAIL_OPENING } from "./retail-orders";
import { type Shop, startShop } from "./till.testkit";

let shop: Shop;
afterEach(() => shop.close());

describe("the price check", () => {
  it("shows a shop's tax-inclusive price as it is, and writes nothing", async () => {
    shop = await startShop();
    const water = await shop.product("Air Mineral 500ml");
    const before = await shop.ctx.events.since(0, 1000);
    expect(await priceCheck(shop.ctx, water, RETAIL_OPENING)).toEqual({
      product: water,
      shelf: { price: 180, tax: 0, includesTax: false },
      taxCode: "NT",
      rateBasisPoints: 0,
      category: "Barangan",
    });
    expect((await shop.ctx.events.since(0, 1000)).events).toHaveLength(before.events.length);
    expect(await listOpenOrders(shop.ctx)).toEqual([]);
  });

  it("adds tax once to a café's price before tax, for the channel the register opens on", async () => {
    shop = await startShop("restaurant");
    const products = (await shop.catalog()).products;
    const taxed = products.find((p) => p.taxCode !== "NT" && p.price > 0);
    if (!taxed) throw new Error("no taxed item in the sample menu");
    await updateOutlet(shop.ctx.db, shop.ctx.outletId, { pricing: "exclusive" });
    const check = await priceCheck(shop.ctx, taxed, { channel: "takeaway" });
    expect(check.taxCode).toBe(taxed.taxCode);
    expect(check.rateBasisPoints).toBeGreaterThan(0);
    expect(check.shelf.includesTax).toBe(true);
    expect(check.shelf.price).toBe(taxed.price + check.shelf.tax);
    const loose = { ...taxed, categoryId: null };
    expect((await priceCheck(shop.ctx, loose, { channel: "takeaway" })).category).toBeNull();
  });
});
