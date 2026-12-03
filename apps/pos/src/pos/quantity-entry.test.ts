import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  entryQuantity,
  MAX_ENTERED_QUANTITY,
  readPadQuantity,
  readQuantityPrefix,
} from "./quantity-entry";
import { addScannedProduct, RETAIL_OPENING } from "./retail-orders";
import { lookupScan, scanCode } from "./scan";
import { buildProductIndex } from "./search";
import { type Shop, startShop } from "./till.testkit";

describe("readQuantityPrefix", () => {
  it("reads 3*, 3 *, 3× with or without the rest", () => {
    expect(readQuantityPrefix("3*")).toEqual({ kind: "quantity", quantity: 3, rest: "" });
    expect(readQuantityPrefix(" 3 * ")).toEqual({ kind: "quantity", quantity: 3, rest: "" });
    expect(readQuantityPrefix("12×milo")).toEqual({ kind: "quantity", quantity: 12, rest: "milo" });
    expect(readQuantityPrefix("3*0400100000014")).toEqual({
      kind: "quantity",
      quantity: 3,
      rest: "0400100000014",
    });
    expect(readQuantityPrefix("003* teh o")).toEqual({
      kind: "quantity",
      quantity: 3,
      rest: "teh o",
    });
  });

  it("refuses 3x (a SKU like 3X), plain text, zero, too many and decimals", () => {
    for (const text of ["3x", "3X", "milo", "3", "*3", "", "0*", "0 * milo"]) {
      expect(readQuantityPrefix(text)).toBeNull();
    }
    expect(MAX_ENTERED_QUANTITY).toBe(999);
    expect(readQuantityPrefix("999*")).toMatchObject({ quantity: 999 });
    expect(readQuantityPrefix("1000*abc")).toEqual({ kind: "tooMany", rest: "abc" });
    expect(readQuantityPrefix("0.5*")).toEqual({ kind: "decimal", text: "0.5", rest: "" });
    expect(readQuantityPrefix("1,5 × beras")).toEqual({
      kind: "decimal",
      text: "1,5",
      rest: "beras",
    });
  });
});

describe("readPadQuantity", () => {
  it("takes 1 to 999, whole", () => {
    expect(readPadQuantity("7")).toEqual({ ok: true, quantity: 7 });
    expect(readPadQuantity("1000")).toEqual({ ok: false, reason: "tooMany" });
    expect(readPadQuantity("0")).toEqual({ ok: false, reason: "whole" });
    expect(readPadQuantity("")).toEqual({ ok: false, reason: "whole" });
    expect(readPadQuantity("1.5")).toEqual({ ok: false, reason: "whole" });
  });
});

describe("entryQuantity", () => {
  it("takes the pad's quantity first, then a typed prefix, and searches what follows it", () => {
    expect(entryQuantity("milo", null)).toEqual({ kind: "none", search: "milo" });
    expect(entryQuantity("", null)).toEqual({ kind: "none", search: "" });
    expect(entryQuantity("3*", null)).toEqual({ kind: "quantity", quantity: 3, search: "" });
    expect(entryQuantity("3*milo", null)).toEqual({
      kind: "quantity",
      quantity: 3,
      search: "milo",
    });
    expect(entryQuantity("milo", 2)).toEqual({ kind: "quantity", quantity: 2, search: "milo" });
    expect(entryQuantity("5*milo", 2)).toEqual({ kind: "quantity", quantity: 2, search: "milo" });
  });

  it("refuses a decimal or more than 999 typed, keeping what follows for the search", () => {
    expect(entryQuantity("0.5*beras", null)).toEqual({
      kind: "refused",
      reason: "whole",
      search: "beras",
    });
    expect(entryQuantity("1000*", null)).toEqual({
      kind: "refused",
      reason: "tooMany",
      search: "",
    });
  });
});

describe("scanning with a quantity", () => {
  let shop: Shop;
  beforeEach(async () => {
    shop = await startShop();
  });
  afterEach(() => shop.close());

  async function scan(
    code: string,
    order: Parameters<typeof scanCode>[2]["order"],
    quantity?: number,
  ) {
    const catalog = await shop.catalog();
    return scanCode(shop.ctx, shop.owner.id, {
      index: buildProductIndex(catalog.products),
      order,
      code,
      opening: RETAIL_OPENING,
      groups: catalog.modifierGroups,
      ...(quantity !== undefined && { quantity }),
    });
  }

  it("adds the quantity on a new line and on top of the same item's line", async () => {
    const first = await scan("0400000000015", null, 3);
    if (first.kind !== "added") throw new Error(first.kind);
    expect(first.order.lines.map((line) => line.quantity)).toEqual([3]);
    const again = await scan("0400000000015", first.order, 2);
    if (again.kind !== "added") throw new Error(again.kind);
    expect(again.order.lines.map((line) => line.quantity)).toEqual([5]);
    const one = await scan("0400000000015", again.order);
    if (one.kind !== "added") throw new Error(one.kind);
    expect(one.order.lines.map((line) => line.quantity)).toEqual([6]);
  });

  it("opens the price or option sheet with the quantity", async () => {
    const veg = await shop.product("Sayur-sayuran");
    const groups = [{ id: "g1", minSelect: 1 }];
    expect(
      await addScannedProduct(shop.ctx, shop.owner.id, null, veg, RETAIL_OPENING, [], 4),
    ).toMatchObject({ kind: "askPrice", quantity: 4 });
    const water = { ...(await shop.product("Air Mineral 500ml")), modifierGroupIds: ["g1"] };
    expect(
      await addScannedProduct(shop.ctx, shop.owner.id, null, water, RETAIL_OPENING, groups, 2),
    ).toMatchObject({ kind: "choose", quantity: 2 });
  });

  it("takes a receipt's code for a receipt before any product, in either case", async () => {
    const code = receiptCode();
    const outcome = await scan(code, null);
    expect(outcome).toEqual({
      kind: "receipt",
      code: { deviceNumber: 2, date: "2026-12-02", count: 42, part: 2 },
    });
    expect(await scan(code.toLowerCase(), null)).toMatchObject({ kind: "receipt" });
    const catalog = await shop.catalog();
    const index = buildProductIndex(catalog.products);
    expect(lookupScan(index, code)).toMatchObject({ kind: "receipt" });
    expect(lookupScan(index, "0400000000015")).toMatchObject({ kind: "product" });
    expect(lookupScan(index, "NOPE-1")).toEqual({ kind: "unknown", code: "NOPE-1" });
  });
});

function receiptCode(): string {
  return "R100226120200042020";
}
