import { gs1CheckDigit } from "@openkedai/core";
import { setLocalSetting } from "@openkedai/db";
import { SYNC_KEYS } from "@openkedai/sync";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HUB_KEYS } from "./hub";
import { buildProductIndex } from "./search";
import { onHandOf, receiveStock, StockNotAllowedError, stockHistory } from "./stock";
import { addVariant, sell, track } from "./stock.testkit";
import {
  countProduct,
  countScan,
  currentStockTake,
  discardStockTake,
  finishStockTake,
  lastPulledAt,
  removeCount,
  startStockTake,
  stockTakeLines,
  syncWarning,
} from "./stock-take";
import { type Shop, startShop } from "./till.testkit";

let shop: Shop;
beforeEach(async () => {
  shop = await startShop("retail");
});
afterEach(() => shop.close());

const tick = () => {
  shop.clock.now = new Date(shop.clock.now.getTime() + 60_000);
};
const level = async (id: string) => {
  await shop.ctx.stock.catchUp();
  return (await onHandOf(shop.ctx, [id])).get(id);
};

describe("a stock take on the device (ADR 0040)", () => {
  it("counts by scans, with a sale between counting and saving counted once", async () => {
    const water = await track(shop, "Air Mineral 500ml");
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: water.id, quantity: 10_000 }],
    });
    const index = buildProductIndex((await shop.catalog()).products);
    const scan = () =>
      countScan(shop.ctx, shop.owner.id, { index, code: "0400000000015", rules: [] });
    tick();
    for (let i = 0; i < 6; i++) await scan();
    const [line] = await stockTakeLines(shop.ctx, (await shop.catalog()).products);
    // 10 expected, 6 on the shelf: 4 are missing.
    expect(line).toMatchObject({ counted: 6000, expected: 10_000, difference: -4000 });

    // A customer buys 2 of the 6 counted before the take is saved.
    tick();
    await sell(shop, [{ product: water, quantity: 2 }]);
    expect(await level(water.id)).toBe(8000);
    tick();
    const done = await finishStockTake(
      shop.ctx,
      shop.owner.id,
      (await shop.catalog()).products,
      "Monthly",
    );
    expect(done).toEqual({ lines: 1 });
    // 6 counted − 2 sold since: 4 on the shelf, as there are.
    expect(await level(water.id)).toBe(4000);
    expect(await currentStockTake(shop.ctx)).toBeNull();
    const [counted] = (await stockHistory(shop.ctx, water.id)).rows;
    expect(counted).toMatchObject({
      kind: "counted",
      quantity: 6000,
      expected: 10_000,
      delta: -4000,
      reason: "device",
      note: "Monthly",
      staffId: shop.owner.id,
    });
  });

  it("a count made after a sale captures the level after it", async () => {
    const water = await track(shop, "Air Mineral 500ml");
    await receiveStock(shop.ctx, shop.owner.id, {
      lines: [{ productId: water.id, quantity: 10_000 }],
    });
    tick();
    await sell(shop, [{ product: water, quantity: 3 }]);
    tick();
    const line = await countProduct(shop.ctx, shop.owner.id, water, 7000);
    expect(line).toMatchObject({ expected: 7000, difference: 0 });
    tick();
    await finishStockTake(shop.ctx, shop.owner.id, (await shop.catalog()).products);
    expect(await level(water.id)).toBe(7000);
  });

  it("asks for weighed items, counts weight labels, and refuses untracked items", async () => {
    const bananas = await track(shop, "Bananas");
    const index = buildProductIndex((await shop.catalog()).products);
    const rules = [
      { prefix: "22", embedded: "weight" as const, layout: "PPIIIIIVVVVVC", decimals: 3 },
    ];
    const body = "22" + "00101" + "01250";
    const label = body + gs1CheckDigit(body);
    const counted = await countScan(shop.ctx, shop.owner.id, { index, code: label, rules });
    expect(counted).toMatchObject({ kind: "counted", line: { counted: 1250 } });
    const tapped = await countScan(shop.ctx, shop.owner.id, {
      index,
      code: "BSK-KLP",
      rules,
    });
    expect(tapped).toMatchObject({ kind: "untracked" });
    const asked = await countScan(shop.ctx, shop.owner.id, {
      index: buildProductIndex([{ ...bananas, barcodes: ["0400000000077"] }]),
      code: "0400000000077",
      rules,
    });
    expect(asked).toMatchObject({ kind: "askCount" });
    expect(await countScan(shop.ctx, shop.owner.id, { index, code: "9555", rules })).toMatchObject({
      kind: "unknown",
    });
  });

  it("opens a parent's variants and counts a variant scanned directly", async () => {
    const tee = await shop.product("Biskut Kelapa");
    const red = await addVariant(shop, tee, "Red", {
      barcodes: ["0400000000107"],
      trackStock: true,
    });
    const index = buildProductIndex((await shop.catalog()).products);
    expect(
      await countScan(shop.ctx, shop.owner.id, { index, code: "BSK-KLP", rules: [] }),
    ).toMatchObject({ kind: "chooseVariant", product: { id: tee.id } });
    expect(
      await countScan(shop.ctx, shop.owner.id, { index, code: "0400000000107", rules: [] }),
    ).toMatchObject({ kind: "counted", line: { product: { id: red.id }, counted: 1000 } });
  });

  it("removes a count, discards the take, and only allowed staff count", async () => {
    const water = await track(shop, "Air Mineral 500ml");
    await countProduct(shop.ctx, shop.owner.id, water, 5000);
    await removeCount(shop.ctx, water.id);
    expect(await stockTakeLines(shop.ctx, (await shop.catalog()).products)).toEqual([]);
    await countProduct(shop.ctx, shop.owner.id, water, 5000);
    await discardStockTake(shop.ctx);
    expect(await currentStockTake(shop.ctx)).toBeNull();
    expect(await level(water.id)).toBe(0);
    const cashier = await shop.staff("cashier");
    await expect(startStockTake(shop.ctx, cashier.id)).rejects.toBeInstanceOf(StockNotAllowedError);
  });

  it("says when this device last synced, and warns after ten minutes", async () => {
    expect(await lastPulledAt(shop.ctx)).toBeNull();
    await setLocalSetting(shop.ctx.db, HUB_KEYS.url, "http://hub.local:8080");
    await setLocalSetting(shop.ctx.db, HUB_KEYS.token, "t".repeat(43));
    expect(await lastPulledAt(shop.ctx)).toBeNull();
    await setLocalSetting(shop.ctx.db, SYNC_KEYS.lastSyncAt, "2026-12-02T05:55:00.000Z");
    expect(await lastPulledAt(shop.ctx)).toBe("2026-12-02T05:55:00.000Z");
    const now = new Date("2026-12-02T06:00:00Z");
    expect(syncWarning("2026-12-02T05:55:00.000Z", true, now)).toBe(false);
    expect(syncWarning("2026-12-02T05:45:00.000Z", true, now)).toBe(true);
    expect(syncWarning(null, true, now)).toBe(true);
    expect(syncWarning(null, false, now)).toBe(false);
  });
});
