import { describe, expect, it } from "vitest";
import { reorder, stockable, variantsOf, withVariants } from "./variants";

const p = (id: string, sortOrder: number, parentId: string | null = null) => ({
  id,
  sortOrder,
  parentId,
});
const tee = p("tee", 1);
const red = p("red", 7, "tee");
const blue = p("blue", 5, "tee");
const mug = p("mug", 2);
const orphan = p("orphan", 3, "gone");
const all = [tee, mug, red, blue, orphan];

describe("variants on the menu", () => {
  it("groups variants under their parent in sort order", () => {
    expect(
      variantsOf(all)
        .get("tee")
        ?.map((v) => v.id),
    ).toEqual(["blue", "red"]);
    expect(variantsOf(all).has("gone")).toBe(false);
  });

  it("puts variants under their parent, and a matched variant under its parent", () => {
    const rows = (shown: typeof all) =>
      withVariants(shown, all).map((row) => `${row.variant ? "  " : ""}${row.product.id}`);
    expect(rows(all)).toEqual(["tee", "  blue", "  red", "mug", "orphan"]);
    expect(rows([red])).toEqual(["tee", "  red"]);
    expect(rows([tee])).toEqual(["tee", "  blue", "  red"]);
    expect(rows([mug, blue])).toEqual(["mug", "tee", "  blue"]);
  });

  it("reorders variants with distinct sort orders, returning only what changed", () => {
    const variants = [p("a", 4), p("b", 4), p("c", 9)];
    expect(reorder(variants, 2, 0).map((x) => [x.product.id, x.sortOrder])).toEqual([
      ["c", 4],
      ["a", 5],
      ["b", 6],
    ]);
    expect(reorder([p("a", 1), p("b", 2)], 0, 1).map((x) => [x.product.id, x.sortOrder])).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
    expect(reorder(variants, 0, -1)).toEqual([]);
    expect(reorder(variants, 1, 1)).toEqual([]);
  });
});

describe("stockable", () => {
  it("keeps tracked items that aren't parents with variants", () => {
    const tracked = all.map((product) => ({ ...product, trackStock: product.id !== "mug" }));
    expect(stockable(tracked).map((product) => product.id)).toEqual(["red", "blue", "orphan"]);
  });
});
