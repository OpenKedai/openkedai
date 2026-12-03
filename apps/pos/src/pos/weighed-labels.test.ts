/**
 * Scale labels at the till (ADR 0039, M15b Part B): the outlet's rules saved on the device, weight
 * and price labels, unknown scale codes, weight labels for items sold by the piece, and the lookup
 * order (barcode, SKU, then labels; never a shop's own 04x code).
 */
import type { ScaleRule } from "@openkedai/core";
import { orderBill } from "@openkedai/core";
import { loadCatalog, saveProduct } from "@openkedai/db";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type PosContext, scopeOf } from "./context";
import { MAX_SCALE_RULES, ScaleRulesError, saveScaleRules, scaleRulesOf } from "./scale-settings";
import { buildProductIndex, lookupCode } from "./search";
import {
  closeTill,
  ean,
  piece,
  product,
  RULES,
  removeTills,
  scan,
  startTill,
} from "./weighed-fixture";

let ctx: PosContext;
afterEach(closeTill);
afterAll(removeTills);

async function start(kind: "retail" | "restaurant" = "retail") {
  ({ ctx } = await startTill(kind));
}

describe("scale labels", () => {
  it("saves the outlet's rules checked by core", async () => {
    await start();
    expect(await scaleRulesOf(ctx)).toEqual([]);
    await saveScaleRules(ctx, RULES);
    expect(await scaleRulesOf(ctx)).toEqual(RULES);
    const twice = [...RULES, { ...(RULES[0] as ScaleRule) }];
    await expect(saveScaleRules(ctx, twice)).rejects.toMatchObject({
      problem: "duplicatePrefix",
    });
    await expect(
      saveScaleRules(ctx, [{ ...(RULES[0] as ScaleRule), prefix: "04" }]),
    ).rejects.toThrow(ScaleRulesError);
    const many = Array.from({ length: MAX_SCALE_RULES + 1 }, () => RULES[0] as ScaleRule);
    await expect(saveScaleRules(ctx, many)).rejects.toThrow(RangeError);
  });

  it("adds a weighed line from a weight label, twice as two lines", async () => {
    await start();
    await saveScaleRules(ctx, RULES);
    // Bananas: scale code 101, RM5.90/kg. 0.346 kg → 204.14 sen → 204.
    const code = ean("220010100346");
    const first = await scan(code, null);
    if (first.kind !== "added") throw new Error(first.kind);
    expect(first.opened).toBe(true);
    const second = await scan(code, first.order);
    if (second.kind !== "added") throw new Error(second.kind);
    expect(second.order.lines).toHaveLength(2);
    expect(second.order.lines[0]).toMatchObject({
      name: "Bananas",
      unitPrice: 590,
      quantity: 346,
      unit: "kg",
      scaleLabel: { code, embedded: "weight" },
    });
    expect(orderBill(second.order).total).toBe(408);
  });

  it("adds one at the label's price from a price label, with an estimated weight", async () => {
    await start();
    await saveScaleRules(ctx, RULES);
    // RM2.05 for bananas at RM5.90/kg: about 0.347 kg; the label's price wins.
    const code = ean("210010100205");
    const result = await scan(code, null);
    if (result.kind !== "added") throw new Error(result.kind);
    expect(result.order.lines[0]).toMatchObject({
      unitPrice: 205,
      quantity: 1,
      scaleLabel: { code, embedded: "price", estimatedQuantity: 347 },
    });
    expect(result.order.lines[0]?.unit).toBeUndefined();
    expect(orderBill(result.order).total).toBe(205);
    // A price label for an item sold by the piece: one at the label's price, no estimate.
    await saveProduct(ctx.db, scopeOf(ctx), { ...(await piece("Roti", 350, "NT")), scaleCode: 7 });
    const roti = await scan(ean("210000700350"), result.order);
    if (roti.kind !== "added") throw new Error(roti.kind);
    expect(roti.order.lines[1]).toMatchObject({ name: "Roti", unitPrice: 350, quantity: 1 });
    expect(roti.order.lines[1]?.scaleLabel?.estimatedQuantity).toBeUndefined();
  });

  it("says when no item has the scale code, or a weight label is for an item sold by the piece", async () => {
    await start();
    await saveScaleRules(ctx, RULES);
    expect(await scan(ean("220099900346"), null)).toEqual({
      kind: "scaleUnknown",
      code: ean("220099900346"),
      itemCode: 999,
    });
    await saveProduct(ctx.db, scopeOf(ctx), { ...(await piece("Roti", 350, "NT")), scaleCode: 7 });
    expect(await scan(ean("220000700346"), null)).toMatchObject({
      kind: "scaleMismatch",
      code: ean("220000700346"),
      product: { name: "Roti" },
    });
    expect(await ctx.events.openOrderIds()).toEqual([]);
  });

  it("finds a barcode or SKU first, reads labels only with rules, and never a shop's own 04x code", async () => {
    await start();
    const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
    const index = buildProductIndex(catalog.products);
    const all = ["20", "21", "22", "23", "24", "25", "26", "27", "28", "29"].map(
      (prefix): ScaleRule => ({ prefix, embedded: "price", layout: "PPIIIIIVVVVVC", decimals: 2 }),
    );
    // The retail sample goods' own codes start 040.
    expect(lookupCode(index, "0400000000015", all)).toMatchObject({ kind: "product" });
    const label = ean("220010100346");
    expect(lookupCode(index, label)).toEqual({ kind: "unknown", code: label });
    // A product given that very code as a barcode is found before the label.
    const bananas = await product("Bananas");
    await saveProduct(ctx.db, scopeOf(ctx), { ...bananas, barcodes: [label] });
    const again = buildProductIndex((await loadCatalog(ctx.db, scopeOf(ctx))).products);
    expect(lookupCode(again, label, RULES)).toMatchObject({ kind: "product" });
  });
});
