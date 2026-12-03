import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RETAIL_OPENING } from "./retail-orders";
import { scanCode } from "./scan";
import { buildProductIndex, searchProducts } from "./search";
import { onHandOf, receiveStock } from "./stock";
import { addVariant, changeProduct } from "./stock.testkit";
import { type Shop, startShop } from "./till.testkit";
import { gridEntries, parentChoices, variantChoices } from "./variants";

let shop: Shop;
beforeEach(async () => {
  shop = await startShop("retail");
});
afterEach(() => shop.close());

/** A T-shirt (the biscuits renamed) with three variants, the red one with its own barcode. */
async function tShirt() {
  const parent = await changeProduct(shop, await shop.product("Biskut Kelapa"), {
    name: "T-shirt",
    sku: "TEE",
    barcodes: [],
  });
  const red = await addVariant(shop, parent, "Red / L", {
    barcodes: ["0400000000107"],
    trackStock: true,
    sortOrder: 1,
  });
  const blue = await addVariant(shop, parent, "Blue / L", { trackStock: true, sortOrder: 2 });
  const green = await addVariant(shop, parent, "Green / L", { sortOrder: 3 });
  return { parent, red, blue, green, products: (await shop.catalog()).products };
}

describe("variants at the till (ADR 0040)", () => {
  it("shows a parent once on the grid with its variants hidden, and lists its choice", async () => {
    const { parent, red, blue, green, products } = await tShirt();
    const index = buildProductIndex(products);
    const grid = gridEntries(products, index.variants).map((p) => p.name);
    expect(grid).toContain("T-shirt");
    expect(grid).not.toContain(red.name);
    expect(grid).toContain("Air Mineral 500ml");
    await receiveStock(shop.ctx, shop.owner.id, { lines: [{ productId: red.id, quantity: 3000 }] });
    await shop.ctx.stock.catchUp();
    const levels = await onHandOf(shop.ctx, [red.id, blue.id, green.id]);
    expect(
      variantChoices(parent, index.variants, levels).map(({ label, onHand }) => [label, onHand]),
    ).toEqual([
      ["Red / L", 3000],
      ["Blue / L", 0],
      ["Green / L", null],
    ]);
    expect(variantChoices(parent, index.variants, null).every((c) => c.onHand === null)).toBe(true);
    expect(gridEntries(products, new Map())).toHaveLength(products.length);
  });

  it("searches find the variants, not the parent", async () => {
    const { products } = await tShirt();
    const index = buildProductIndex(products);
    expect(searchProducts(index, "t-shirt").map((p) => p.name)).toEqual([
      "T-shirt Red / L",
      "T-shirt Blue / L",
      "T-shirt Green / L",
    ]);
    expect(searchProducts(index, "TEE")).toEqual([]);
  });

  it("a variant's barcode adds the variant; the parent's code opens the choice", async () => {
    const { parent, red, products } = await tShirt();
    const index = buildProductIndex(products);
    const input = { index, order: null, opening: RETAIL_OPENING, groups: [] };
    const added = await scanCode(shop.ctx, shop.owner.id, { ...input, code: "0400000000107" });
    expect(added.kind).toBe("added");
    if (added.kind === "added") expect(added.order.lines[0]?.productId).toBe(red.id);
    expect(await scanCode(shop.ctx, shop.owner.id, { ...input, code: "TEE" })).toMatchObject({
      kind: "chooseVariant",
      product: { id: parent.id },
    });
  });

  it("offers as parents only products that aren't variants, and none to a parent", async () => {
    const { parent, red, products } = await tShirt();
    const water = products.find((p) => p.name === "Air Mineral 500ml") ?? null;
    const offered = parentChoices(products, water).map((p) => p.id);
    expect(offered).toContain(parent.id);
    expect(offered).not.toContain(red.id);
    expect(offered).not.toContain(water?.id);
    expect(parentChoices(products, parent)).toEqual([]);
    expect(parentChoices(products, null).map((p) => p.id)).toContain(water?.id);
  });
});
