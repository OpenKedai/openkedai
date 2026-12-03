import type { Product } from "@openkedai/db";
import { describe, expect, it } from "vitest";
import { readStockForm, stockFormOf } from "./product-stock";

const empty = stockFormOf(null);

describe("the product form's stock fields (ADR 0040)", () => {
  it("starts from the saved item, the low level in its unit", () => {
    const saved = { trackStock: true, lowStock: 2500, parentId: "p", variantLabel: "Red" };
    expect(stockFormOf(saved as Product)).toEqual({
      trackStock: true,
      countText: "",
      lowText: "2.500",
      parentId: "p",
      variantLabel: "Red",
    });
    expect(empty).toMatchObject({ trackStock: false, lowText: "", parentId: null });
  });

  it("reads tracking with the count asked when switched on, and a low level", () => {
    const read = readStockForm(
      { ...empty, trackStock: true, countText: "24", lowText: "5" },
      null,
      false,
    );
    expect(read).toEqual({
      ok: true,
      fields: { trackStock: true, lowStock: 5000, parentId: null, variantLabel: null },
      count: 24_000,
    });
    // Already tracking: no count, whatever the field holds.
    expect(
      readStockForm({ ...empty, trackStock: true, countText: "24" }, null, true),
    ).toMatchObject({ count: null });
    expect(
      readStockForm({ ...empty, trackStock: true, countText: "12.345" }, "kg", false),
    ).toMatchObject({ count: 12_345 });
  });

  it("names the field that can't be read", () => {
    expect(readStockForm({ ...empty, lowText: "-1" }, null, false)).toEqual({
      ok: false,
      field: "low",
    });
    expect(readStockForm({ ...empty, trackStock: true, countText: "x" }, null, false)).toEqual({
      ok: false,
      field: "count",
    });
    expect(readStockForm({ ...empty, parentId: "p", variantLabel: " " }, null, false)).toEqual({
      ok: false,
      field: "label",
    });
    expect(
      readStockForm({ ...empty, parentId: "p", variantLabel: " Red / L " }, null, false),
    ).toMatchObject({
      fields: { parentId: "p", variantLabel: "Red / L" },
    });
  });
});
