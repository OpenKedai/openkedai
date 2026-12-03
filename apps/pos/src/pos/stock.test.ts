import { updateOutlet } from "@openkedai/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scopeOf } from "./context";
import { addItem, getOrder, openOrderWithItem } from "./orders";
import { priceCheck } from "./price-check";
import { refundOrder } from "./refunds";
import { RETAIL_OPENING } from "./retail-orders";
import {
  adjustStock,
  mayManageStock,
  mayManageStockAs,
  onHandOf,
  receiveStock,
  StockInputError,
  StockNotAllowedError,
  setStockCount,
  stockHistory,
  stockList,
  stockShown,
} from "./stock";
import { changeProduct, sell, track } from "./stock.testkit";
import { setStockRole, setWarnOutOfStock } from "./stock-settings";
import { addedProductId, stockWarningFor } from "./stock-warning";
import { type Shop, startShop } from "./till.testkit";

let shop: Shop;
beforeEach(async () => {
  shop = await startShop("retail");
});
afterEach(() => shop.close());

/** On hand after catching up; the clock moves a minute, so the history's order is the test's. */
const level = async (id: string) => {
  shop.clock.now = new Date(shop.clock.now.getTime() + 60_000);
  await shop.ctx.stock.catchUp();
  return (await onHandOf(shop.ctx, [id])).get(id);
};

describe("stock on the device (ADR 0040)", () => {
  it("receives, sells, refunds back on the shelf or written off, and adjusts, level after each", async () => {
    const water = await track(shop, "Air Mineral 500ml", 3000);
    expect(await level(water.id)).toBe(0);
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: water.id, quantity: 10_000 }],
      supplier: "  Syarikat Air  ",
      reference: "DO-1",
    });
    expect(await level(water.id)).toBe(10_000);

    const orderId = await sell(shop, [{ product: water, quantity: 3 }]);
    expect(await level(water.id)).toBe(7000);

    const lineId = (await getOrder(shop.ctx, orderId)).lines[0]?.lineId ?? "";
    await refundOrder(shop.ctx, shop.owner.id, orderId, {
      lines: [{ lineId, quantity: 1 }],
      method: "cash",
      reason: "Changed mind",
      restock: new Map([[lineId, true]]),
    });
    expect(await level(water.id)).toBe(8000);
    const written = await refundOrder(shop.ctx, shop.owner.id, orderId, {
      lines: [{ lineId, quantity: 1 }],
      method: "cash",
      reason: "Leaking",
      restock: new Map([[lineId, false]]),
    });
    expect(written.refunds[1]?.lines?.[0]?.restock).toBe(false);
    expect(await level(water.id)).toBe(8000);

    await adjustStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: water.id, delta: -2000 }],
      reason: "damaged",
    });
    expect(await level(water.id)).toBe(6000);

    const { rows } = await stockHistory(shop.ctx, water.id);
    expect(rows.map((row) => row.kind)).toEqual([
      "adjusted",
      "written_off",
      "refund",
      "sale",
      "received",
    ]);
    expect(rows.at(-1)).toMatchObject({ supplier: "Syarikat Air", reference: "DO-1" });
    expect(rows.every((row) => row.staffId === shop.owner.id)).toBe(true);
  });

  it("takes a weighed sale's thousandths and a refund of part of it", async () => {
    const bananas = await track(shop, "Bananas");
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: bananas.id, quantity: 12_345 }],
    });
    const orderId = await sell(shop, [{ product: bananas, quantity: 1_250 }]);
    expect(await level(bananas.id)).toBe(11_095);
    const lineId = (await getOrder(shop.ctx, orderId)).lines[0]?.lineId ?? "";
    await refundOrder(shop.ctx, shop.owner.id, orderId, {
      lines: [{ lineId, quantity: 250 }],
      method: "cash",
      reason: "Bruised",
    });
    // No restock given: read as back on the shelf.
    expect(await level(bananas.id)).toBe(11_345);
  });

  it("leaves `restock` out of refund lines it wasn't asked for", async () => {
    const water = await shop.product("Air Mineral 500ml");
    const orderId = await sell(shop, [{ product: water, quantity: 2 }]);
    const lineId = (await getOrder(shop.ctx, orderId)).lines[0]?.lineId ?? "";
    const after = await refundOrder(shop.ctx, shop.owner.id, orderId, {
      lines: [{ lineId, quantity: 1 }],
      method: "cash",
      reason: "x",
    });
    expect(after.refunds[0]?.lines?.[0]).not.toHaveProperty("restock");
  });

  it("refuses untracked, unknown and repeated products, zero amounts and Other without a note", async () => {
    const water = await shop.product("Air Mineral 500ml");
    const refused = (problem: string) =>
      expect.objectContaining({ name: "StockInputError", problem });
    await expect(
      receiveStock(shop.ctx, shop.owner.id, { lines: [{ productId: water.id, quantity: 1000 }] }),
    ).rejects.toEqual(refused("untracked"));
    await expect(
      receiveStock(shop.ctx, shop.owner.id, { lines: [{ productId: "nope", quantity: 1000 }] }),
    ).rejects.toEqual(refused("unknown"));
    const tracked = await track(shop, "Air Mineral 500ml");
    await expect(
      receiveStock(shop.ctx, shop.owner.id, {
        lines: [
          { productId: tracked.id, quantity: 1000 },
          { productId: tracked.id, quantity: 1000 },
        ],
      }),
    ).rejects.toEqual(refused("twice"));
    await expect(
      receiveStock(shop.ctx, shop.owner.id, { lines: [{ productId: tracked.id, quantity: 0 }] }),
    ).rejects.toBeInstanceOf(StockInputError);
    await expect(
      adjustStock(shop.ctx, shop.owner.id, {
        lines: [{ productId: tracked.id, delta: 1000 }],
        reason: "other",
      }),
    ).rejects.toEqual(refused("note"));
    await adjustStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: tracked.id, delta: 1000 }],
      reason: "other",
      note: "Sample from supplier",
    });
    expect(await level(tracked.id)).toBe(1000);
  });

  it("lets only the roles the outlet's stockRole allows change stock; only an owner sets it", async () => {
    const water = await track(shop, "Air Mineral 500ml");
    const cashier = await shop.staff("cashier");
    const manager = await shop.staff("manager");
    expect(await mayManageStock(shop.ctx, manager.id)).toBe(true);
    expect(await mayManageStock(shop.ctx, cashier.id)).toBe(false);
    await expect(
      receiveStock(shop.ctx, cashier.id, { lines: [{ productId: water.id, quantity: 1000 }] }),
    ).rejects.toBeInstanceOf(StockNotAllowedError);
    await expect(setStockRole(shop.ctx, manager, "cashier")).rejects.toThrow();
    await setStockRole(shop.ctx, shop.owner, "cashier");
    await receiveStock(shop.ctx, cashier.id, { lines: [{ productId: water.id, quantity: 1000 }] });
    await setStockRole(shop.ctx, shop.owner, "owner");
    expect(await mayManageStock(shop.ctx, manager.id)).toBe(false);
    expect(mayManageStockAs({ stockRole: "owner" }, { role: "owner" })).toBe(true);
  });

  it("counts one product: the level becomes the count", async () => {
    const water = await track(shop, "Air Mineral 500ml");
    await sell(shop, [{ product: water, quantity: 2 }]);
    expect(await level(water.id)).toBe(-2000);
    await setStockCount(shop.ctx, shop.owner.id, water.id, 24_000, "product");
    expect(await level(water.id)).toBe(24_000);
    const [count] = (await stockHistory(shop.ctx, water.id)).rows;
    expect(count).toMatchObject({ kind: "counted", quantity: 24_000, expected: -2000 });
    expect(count?.reason).toBe("product");
  });

  it("lists tracked items sold themselves, filtered low or below zero, searched by name or code", async () => {
    const water = await track(shop, "Air Mineral 500ml", 5000);
    const biscuits = await track(shop, "Biskut Kelapa", 1000);
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [
        { productId: water.id, quantity: 4000 },
        { productId: biscuits.id, quantity: 9000 },
      ],
    });
    await sell(shop, [{ product: biscuits, quantity: 10 }]);
    await shop.ctx.stock.catchUp();
    const { products } = await shop.catalog();
    const names = async (filter: "all" | "low" | "negative", query = "") =>
      (await stockList(shop.ctx, products, new Set(), filter, query)).map(
        (view) => `${view.product.name} ${view.state}`,
      );
    expect(await names("all")).toEqual(["Air Mineral 500ml low", "Biskut Kelapa out"]);
    expect(await names("low")).toEqual(["Air Mineral 500ml low", "Biskut Kelapa out"]);
    expect(await names("negative")).toEqual(["Biskut Kelapa out"]);
    expect(await names("all", "bsk-klp")).toEqual(["Biskut Kelapa out"]);
    expect(await names("all", "0400000000015")).toEqual(["Air Mineral 500ml low"]);
    expect(await stockList(shop.ctx, products, new Set([water.id]))).toHaveLength(1);
  });

  it("shows stock alone, or on a hub that lists the feature", () => {
    expect(stockShown(null)).toBe(true);
    expect(stockShown({ url: "u", token: "t", name: "h", features: ["stock"] })).toBe(true);
    expect(stockShown({ url: "u", token: "t", name: "h", features: ["qr-orders"] })).toBe(false);
    expect(stockShown({ url: "u", token: "t", name: "h" })).toBe(false);
  });

  it("fills the price check's stock only for a tracked item on a till that shows stock", async () => {
    const water = await track(shop, "Air Mineral 500ml");
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: water.id, quantity: 24_000 }],
    });
    expect((await priceCheck(shop.ctx, water, RETAIL_OPENING, { stock: true })).stock).toEqual({
      onHand: 24_000,
    });
    expect(await priceCheck(shop.ctx, water, RETAIL_OPENING, { stock: false })).not.toHaveProperty(
      "stock",
    );
    const biscuits = await shop.product("Biskut Kelapa");
    expect(
      await priceCheck(shop.ctx, biscuits, RETAIL_OPENING, { stock: true }),
    ).not.toHaveProperty("stock");
  });
});

describe("the out-of-stock notice", () => {
  it("warns when the order takes more than on hand, never blocks, and follows the setting", async () => {
    const water = await track(shop, "Air Mineral 500ml");
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: water.id, quantity: 1000 }],
    });
    const choice = { product: water, modifiers: [], quantity: 1 };
    const first = await openOrderWithItem(shop.ctx, shop.owner.id, RETAIL_OPENING, choice);
    expect(addedProductId(null, first)).toBe(water.id);
    // The last one on the shelf sells quietly.
    expect(await stockWarningFor(shop.ctx, first, water, true)).toBeNull();
    const second = await addItem(shop.ctx, shop.owner.id, first.id, choice);
    expect(addedProductId(first, second)).toBe(water.id);
    expect(await stockWarningFor(shop.ctx, second, water, true)).toEqual({ onHand: 1000 });
    expect(await stockWarningFor(shop.ctx, second, water, false)).toBeNull();
    await setWarnOutOfStock(shop.ctx, false);
    expect(await stockWarningFor(shop.ctx, second, water, true)).toBeNull();
    await setWarnOutOfStock(shop.ctx, true);
    const untracked = await changeProduct(shop, water, { trackStock: false });
    expect(await stockWarningFor(shop.ctx, second, untracked, true)).toBeNull();
    expect(addedProductId(second, second)).toBeNull();
  });

  it("warns for a weighed item past its kilograms", async () => {
    const bananas = await track(shop, "Bananas");
    await updateOutlet(shop.ctx.db, scopeOf(shop.ctx).outletId, { warnOutOfStock: true });
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: bananas.id, quantity: 500 }],
    });
    const order = await openOrderWithItem(shop.ctx, shop.owner.id, RETAIL_OPENING, {
      product: bananas,
      modifiers: [],
      quantity: 700,
    });
    expect(await stockWarningFor(shop.ctx, order, bananas, true)).toEqual({ onHand: 500 });
  });
});
