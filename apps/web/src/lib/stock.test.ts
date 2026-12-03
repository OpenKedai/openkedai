import { describe, expect, it } from "vitest";
import {
  cursorOf,
  differenceText,
  movementsPath,
  quantityInput,
  quantityText,
  readQuantity,
  stockName,
} from "./stock";

describe("stock quantities on the back office's pages", () => {
  it("writes pieces as whole numbers and measured stock with its unit", () => {
    expect(quantityText(24_000, null)).toBe("24");
    expect(quantityText(12_345, "kg")).toBe("12.345 kg");
    expect(quantityText(-2000, null)).toBe("−2");
    expect(quantityText(1500, undefined)).toBe("1.500");
    expect(differenceText(3000, null)).toBe("+3");
    expect(differenceText(-250, "kg")).toBe("−0.250 kg");
    expect(differenceText(0, null)).toBe("0");
    expect(quantityInput(12_500)).toBe("12.500");
    expect(quantityInput(3000)).toBe("3");
    expect(quantityInput(null)).toBe("");
  });

  it("reads typed quantities by the rule of the form", () => {
    expect(readQuantity("12", null, "positive")).toBe(12_000);
    expect(readQuantity("0,5", "kg", "positive")).toBe(500);
    expect(readQuantity("0", null, "positive")).toBeNull();
    expect(readQuantity("0", null, "zeroOrMore")).toBe(0);
    expect(readQuantity("-1", null, "zeroOrMore")).toBeNull();
    expect(readQuantity("−2", null, "notZero")).toBe(-2000);
    expect(readQuantity("0", null, "notZero")).toBeNull();
    expect(readQuantity("1.2345", null, "positive")).toBeNull();
    expect(readQuantity("", null, "zeroOrMore")).toBeNull();
    expect(readQuantity("abc", null, "positive")).toBeNull();
  });

  it("names variants under their parent and its label", () => {
    expect(stockName({ name: "T-shirt Red", parentName: "T-shirt", variantLabel: "Red" })).toEqual({
      name: "T-shirt",
      variant: "Red",
    });
    expect(stockName({ name: "Mug", parentName: null, variantLabel: null })).toEqual({
      name: "Mug",
      variant: null,
    });
  });

  it("pages an item's movements by the last row's time and id", () => {
    const before = cursorOf({ occurredAt: "2026-12-02T10:00:00+08:00", id: "e1:p" });
    expect(movementsPath("p 1", before)).toBe(
      "/api/admin/stock/products/p%201/movements?before=2026-12-02T10%3A00%3A00%2B08%3A00%00e1%3Ap&limit=50",
    );
    expect(movementsPath("p")).toBe("/api/admin/stock/products/p/movements?limit=50");
  });
});
