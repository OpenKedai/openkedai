import { sen } from "@openkedai/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { schema } from "../index";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import { createStockProjector } from "../stock/projector";
import {
  allStockLevels,
  archive,
  clearTake,
  costHistory,
  costsOf,
  createOutlet,
  exportCatalogRows,
  historyCursor,
  isSellable,
  loadCatalog,
  removeTakeLine,
  saveProduct,
  saveTakeLine,
  setCost,
  stockHistoryBetween,
  stockHistoryOf,
  takeLines,
  updateOutlet,
  VariantError,
  variantGroups,
} from "./index";

const scope = { tenantId: "t1", outletId: "kl1" };
let open: OpenDatabase;
beforeEach(async () => {
  open = await openDatabase(":memory:");
  await createOutlet(open.db, {
    id: "kl1",
    tenantId: "t1",
    code: "KL1",
    name: "Kedai",
    country: "MY",
  });
});
afterEach(() => open.close());

const product = (name: string, extra = {}) =>
  saveProduct(open.db, scope, { categoryId: null, name, price: 1000, taxCode: "SR6", ...extra });

describe("variants (ADR 0040)", () => {
  it("groups variants under their parent; the parent isn't sold itself", async () => {
    const tee = await product("T-shirt");
    const large = await product("T-shirt L", { parentId: tee, variantLabel: " L ", sortOrder: 2 });
    const small = await product("T-shirt S", { parentId: tee, variantLabel: "S", sortOrder: 1 });
    const mug = await product("Mug");
    const { products } = await loadCatalog(open.db, scope);
    expect(products.find((p) => p.id === large)).toMatchObject({
      parentId: tee,
      variantLabel: "L",
      trackStock: false,
      lowStock: null,
    });
    const groups = variantGroups(products);
    expect(groups.get(tee)?.map((p) => p.id)).toEqual([small, large]);
    const byId = (id: string) => products.find((p) => p.id === id) as (typeof products)[number];
    expect(isSellable(byId(tee), groups)).toBe(false);
    expect(isSellable(byId(small), groups)).toBe(true);
    expect(isSellable(byId(mug), groups)).toBe(true);
  });

  it("ignores links to a missing, archived or nested parent", () => {
    const row = (id: string, parentId: string | null, archivedAt: string | null = null) => ({
      id,
      parentId,
      archivedAt,
      sortOrder: 0,
      name: id,
    });
    const groups = variantGroups([
      row("a", null),
      row("a1", "a"),
      row("a2", "a", "2026-12-01"),
      row("x1", "gone"),
      row("b", null, "2026-12-01"),
      row("b1", "b"),
      row("a1x", "a1"),
    ]);
    expect([...groups.keys()]).toEqual(["a"]);
    expect(groups.get("a")?.map((p) => p.id)).toEqual(["a1"]);
  });

  it("refuses a variant of a variant, a parent with variants, itself, and a missing parent", async () => {
    const tee = await product("T-shirt");
    const red = await product("T-shirt red", { parentId: tee });
    const problem = (input: object) =>
      product("X", input).then(
        () => null,
        (error: unknown) => (error instanceof VariantError ? error.problem : String(error)),
      );
    expect(await problem({ parentId: red })).toBe("variantOfVariant");
    expect(await problem({ id: tee, parentId: await product("Mug") })).toBe("parentHasVariants");
    expect(await problem({ id: "self", parentId: "self" })).toBe("selfParent");
    expect(await problem({ parentId: "nope" })).toBe("parentMissing");
    await expect(product("X", { lowStock: -1 })).rejects.toThrow(RangeError);
    await expect(product("X", { variantLabel: "x".repeat(61) })).rejects.toThrow(RangeError);
  });

  it("archives a parent's variants with it", async () => {
    const tee = await product("T-shirt", { trackStock: true, lowStock: 5000 });
    await product("T-shirt red", { parentId: tee });
    await archive(open.db, scope, schema.products, [tee]);
    expect((await loadCatalog(open.db, scope)).products).toEqual([]);
  });
});

describe("cost prices (ADR 0040)", () => {
  it("keep the current cost and every change; never in catalog rows", async () => {
    const tee = await product("T-shirt");
    const at = "2026-12-02T10:00:00.000Z";
    await setCost(open.db, scope, {
      productId: tee,
      cost: sen(1250),
      source: "form",
      staffId: "s1",
      at,
    });
    await setCost(open.db, scope, {
      productId: tee,
      cost: sen(1250),
      source: "receipt",
      staffId: "s1",
      at,
    });
    await setCost(open.db, scope, {
      productId: tee,
      cost: sen(1300),
      source: "receipt",
      eventId: "E1",
      staffId: "s2",
      at: "2026-12-02T11:00:00.000Z",
    });
    expect(await costsOf(open.db, scope)).toEqual(new Map([[tee, 1300]]));
    expect(await costsOf(open.db, scope, [tee, "other"])).toEqual(new Map([[tee, 1300]]));
    expect((await costHistory(open.db, tee)).map((c) => [c.cost, c.source, c.eventId])).toEqual([
      [1300, "receipt", "E1"],
      [1250, "form", null],
    ]);
    const rows = JSON.stringify(await exportCatalogRows(open.db, "t1"));
    expect(rows).not.toMatch(/cost/i);
    expect(rows).not.toContain("1300");
    await setCost(open.db, scope, {
      productId: tee,
      cost: null,
      source: "form",
      staffId: "s1",
      at,
    });
    expect(await costsOf(open.db, scope)).toEqual(new Map());
    await expect(
      setCost(open.db, scope, { productId: tee, cost: sen(-1), source: "form", staffId: "s1", at }),
    ).rejects.toThrow(RangeError);
  });
});

describe("outlet stock settings", () => {
  it("warn when out of stock and let managers manage stock by default", async () => {
    const outlet = await updateOutlet(open.db, "kl1", {});
    expect(outlet).toMatchObject({ warnOutOfStock: true, stockRole: "manager" });
    expect(
      await updateOutlet(open.db, "kl1", { warnOutOfStock: false, stockRole: "cashier" }),
    ).toMatchObject({ warnOutOfStock: false, stockRole: "cashier" });
  });
});

describe("stock reads", () => {
  it("pages a product's history, lists movements between dates and every outlet's levels", async () => {
    const event = (n: number, outletId: string, productId: string, quantity: number) => ({
      id: `01K${String(n).padStart(23, "0")}`,
      type: "stock.received",
      schemaVersion: 1,
      tenantId: "t1",
      outletId,
      deviceId: "dev-1",
      staffId: "s1",
      deviceSeq: n,
      occurredAt: `2026-12-0${n}T09:00:00+08:00`,
      payload: { movementId: `m${n}`, lines: [{ productId, quantity }] },
    });
    await open.events.append([
      event(1, "kl1", "tee", 1000),
      event(2, "kl1", "tee", 2000),
      event(3, "kl1", "tee", 3000),
      event(4, "kl2", "tee", 4000),
    ] as never);
    await createStockProjector(open.db, open.events).catchUp();
    const first = await stockHistoryOf(open.db, scope, "tee", { limit: 2 });
    expect(first.rows.map((row) => row.quantity)).toEqual([3000, 2000]);
    expect(first.more).toBe(true);
    const second = await stockHistoryOf(open.db, scope, "tee", {
      before: historyCursor(first.rows[1] as never),
    });
    expect(second).toMatchObject({ more: false, rows: [{ quantity: 1000 }] });
    expect((await stockHistoryBetween(open.db, scope, "2026-12-02", "2026-12-03")).length).toBe(2);
    expect(await allStockLevels(open.db, "t1")).toEqual([
      { outletId: "kl1", productId: "tee", onHand: 6000 },
      { outletId: "kl2", productId: "tee", onHand: 4000 },
    ]);
    expect(await allStockLevels(open.db, "t1", ["nope"])).toEqual([]);
  });

  it("keeps a device's stock take lines until it is cleared", async () => {
    const line = (productId: string, counted: number, countedAt: string) => ({
      takeId: "take-1",
      productId,
      counted,
      expected: 5000,
      countedAt,
      staffId: "s1",
    });
    await saveTakeLine(open.db, scope, line("b", 3000, "2026-12-02T10:00:00Z"));
    await saveTakeLine(open.db, scope, line("a", 1000, "2026-12-02T10:01:00Z"));
    await saveTakeLine(open.db, scope, line("b", 4000, "2026-12-02T10:02:00Z"));
    expect((await takeLines(open.db, "take-1")).map((l) => [l.productId, l.counted])).toEqual([
      ["a", 1000],
      ["b", 4000],
    ]);
    await removeTakeLine(open.db, "take-1", "a");
    expect(await takeLines(open.db, "take-1")).toHaveLength(1);
    await clearTake(open.db, "take-1");
    expect(await takeLines(open.db, "take-1")).toEqual([]);
  });
});
