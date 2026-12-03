/**
 * How a scan is read, now that the till features (ADR 0042) and items sold by weight (ADR 0039)
 * both change it: a receipt's code first, then a product's code or SKU, then a scale label by the
 * outlet's rules; a typed quantity for items sold by the piece, refused for a weighed item or a
 * label. Pins the merge of the two branches (91f78ef).
 */
import type { ScaleRule } from "@openkedai/core";
import { loadCatalog, saveProduct } from "@openkedai/db";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type PosContext, scopeOf } from "./context";
import { RETAIL_OPENING } from "./retail-orders";
import { saveScaleRules, scaleRulesOf } from "./scale-settings";
import { lookupScan, scanCode } from "./scan";
import { buildProductIndex } from "./search";
import { closeTill, ean, product, RULES, removeTills, startTill, weighed } from "./weighed-fixture";

let ctx: PosContext;
let ownerId: string;
afterEach(closeTill);
afterAll(removeTills);

/** Every start a scale may print (20-29), as price labels: the widest the rules can read. */
const ALL_STARTS = ["20", "21", "22", "23", "24", "25", "26", "27", "28", "29"].map(
  (prefix): ScaleRule => ({ prefix, embedded: "price", layout: "PPIIIIIVVVVVC", decimals: 2 }),
);
/** `KL1-T2-0042/2` paid on 2 December 2026 (ADR 0042's example). */
const RECEIPT = "R100226120200042020";

async function start(rules: readonly ScaleRule[] = RULES) {
  ({ ctx, ownerId } = await startTill("retail"));
  await saveScaleRules(ctx, rules);
}

async function scan(code: string, quantity?: number) {
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  return scanCode(ctx, ownerId, {
    index: buildProductIndex(catalog.products),
    order: null,
    code,
    opening: RETAIL_OPENING,
    groups: catalog.modifierGroups,
    rules: await scaleRulesOf(ctx),
    ...(quantity !== undefined && { quantity }),
  });
}

async function index() {
  return buildProductIndex((await loadCatalog(ctx.db, scopeOf(ctx))).products);
}

describe("reading a scan", () => {
  it("never reads a receipt's code as a scale label or a product, with or without a quantity", async () => {
    await start(ALL_STARTS);
    // A SKU may spell a receipt's code (ADR 0042 refuses it as a barcode only): the receipt wins.
    const water = await product("Air Mineral 500ml");
    await saveProduct(ctx.db, scopeOf(ctx), { ...water, sku: RECEIPT });
    for (const code of [RECEIPT, RECEIPT.toLowerCase(), ` ${RECEIPT} `]) {
      expect(await scan(code)).toEqual({
        kind: "receipt",
        code: { deviceNumber: 2, date: "2026-12-02", count: 42, part: 2 },
      });
    }
    expect(await scan(RECEIPT, 3)).toMatchObject({ kind: "receipt" });
    expect(lookupScan(await index(), RECEIPT, ALL_STARTS)).toMatchObject({ kind: "receipt" });
    expect(await ctx.events.openOrderIds()).toEqual([]);
  });

  it("reads a shop-made 04x code as a product, never a label, and takes a typed quantity", async () => {
    await start(ALL_STARTS);
    // A code this device's segment (002) would generate: 04 002 0000001 and its check digit.
    const made = ean("040020000001");
    const water = await product("Air Mineral 500ml");
    await saveProduct(ctx.db, scopeOf(ctx), { ...water, barcodes: [...water.barcodes, made] });
    expect(lookupScan(await index(), made, ALL_STARTS)).toMatchObject({
      kind: "product",
      product: { name: "Air Mineral 500ml" },
    });
    const added = await scan(made, 3);
    if (added.kind !== "added") throw new Error(added.kind);
    expect(added.order.lines).toMatchObject([{ name: "Air Mineral 500ml", quantity: 3 }]);
  });

  it("refuses a typed quantity with a scale label and adds nothing; without one it adds", async () => {
    await start();
    // Bananas: scale code 101, RM5.90/kg; a weight label of 0.346 kg and a price label of RM2.05.
    for (const label of [ean("220010100346"), ean("210010100205")]) {
      expect(await scan(label, 3)).toMatchObject({
        kind: "quantityRefused",
        product: { name: "Bananas" },
      });
    }
    expect(await ctx.events.openOrderIds()).toEqual([]);
    const added = await scan(ean("220010100346"));
    if (added.kind !== "added") throw new Error(added.kind);
    expect(added.order.lines).toMatchObject([{ name: "Bananas", quantity: 346, unit: "kg" }]);
  });

  it("refuses a typed quantity for an item sold by weight found by its code; without one it asks the weight", async () => {
    await start();
    const udang = await weighed("Udang", 1290, "NT");
    const code = ean("040020000002");
    await saveProduct(ctx.db, scopeOf(ctx), { ...udang, barcodes: [code] });
    expect(await scan(code, 2)).toMatchObject({ kind: "quantityRefused" });
    expect(await scan(code, 1)).toMatchObject({ kind: "quantityRefused" });
    expect(await scan(code)).toMatchObject({ kind: "askWeight", product: { name: "Udang" } });
    expect(await ctx.events.openOrderIds()).toEqual([]);
  });

  it("lets a price check read a scale label with the outlet's rules", async () => {
    await start();
    const label = ean("220010100346");
    expect(lookupScan(await index(), label, await scaleRulesOf(ctx))).toMatchObject({
      kind: "scale",
      product: { name: "Bananas" },
      label: { embedded: "weight", quantity: 346 },
    });
    // Without the rules the label is just an unknown code: the price check must pass them.
    expect(lookupScan(await index(), label)).toEqual({ kind: "unknown", code: label });
  });
});
