import { type ScaleRule, sen } from "@openkedai/core";
import { describe, expect, it } from "vitest";
import { decimalChoices, nextScaleRule, tryScaleCode, withEmbedded } from "./scale-settings";

const rule = (prefix: string): ScaleRule => ({
  prefix,
  embedded: "weight",
  layout: "PPIIIIIVVVVVC",
  decimals: 3,
});

describe("scale label settings", () => {
  it("adds a rule for the first free start, none once all ten are taken", () => {
    expect(nextScaleRule([])).toEqual(rule("20"));
    expect(nextScaleRule([rule("20"), rule("22")])?.prefix).toBe("21");
    const all = ["20", "21", "22", "23", "24", "25", "26", "27", "28", "29"].map(rule);
    expect(nextScaleRule(all)).toBeNull();
  });

  it("switches between price and weight with the decimals each allows", () => {
    expect(withEmbedded(rule("21"), "price")).toMatchObject({ embedded: "price", decimals: 2 });
    expect(withEmbedded({ ...rule("21"), decimals: 1 }, "weight").decimals).toBe(3);
    expect(decimalChoices("price")).toEqual([0, 1, 2]);
    expect(decimalChoices("weight")).toEqual([0, 1, 2, 3]);
  });

  it("reads a typed code by the rules for Try a code", () => {
    const rules = [rule("22"), { ...withEmbedded(rule("21"), "price") }];
    expect(tryScaleCode(" 2201234003463 ", rules)).toEqual({
      code: "2201234003463",
      itemCode: 1234,
      embedded: "weight",
      quantity: 346,
    });
    expect(tryScaleCode("2101234004456", rules)).toMatchObject({ price: sen(445) });
    expect(tryScaleCode("0401234567893", rules)).toBeNull();
    expect(tryScaleCode("hello", rules)).toBeNull();
  });
});
