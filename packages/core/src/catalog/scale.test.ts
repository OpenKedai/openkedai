import { describe, expect, it } from "vitest";
import { sen } from "../money";
import { gs1CheckDigit } from "./barcode";
import {
  DEFAULT_SCALE_LAYOUT,
  estimateQuantity,
  MAX_SCALE_CODE,
  readScaleLabel,
  SCALE_LAYOUTS,
  SCALE_PREFIXES,
  type ScaleRule,
  scaleRuleProblem,
  scaleRulesProblem,
} from "./scale";

/** A 13-digit code from its first 12 digits, with its check digit. */
const ean = (twelve: string) => `${twelve}${gs1CheckDigit(twelve)}`;

const rules: ScaleRule[] = [
  { prefix: "21", embedded: "price", layout: "PPIIIIIVVVVVC", decimals: 2 },
  { prefix: "22", embedded: "weight", layout: "PPIIIIIVVVVVC", decimals: 3 },
  { prefix: "23", embedded: "price", layout: "PPIIIIXVVVVVC", decimals: 2 },
];

describe("scale label constants", () => {
  it("cover prefixes 20 to 29 and three layouts, the first the default", () => {
    expect(SCALE_PREFIXES).toHaveLength(10);
    expect(SCALE_LAYOUTS[0]).toBe(DEFAULT_SCALE_LAYOUT);
    expect(MAX_SCALE_CODE).toBe(999_999);
    for (const layout of SCALE_LAYOUTS) {
      expect(scaleRuleProblem({ prefix: "20", embedded: "price", layout, decimals: 2 })).toBe(
        undefined,
      );
    }
  });
});

describe("readScaleLabel", () => {
  it.each([
    ["2101234004456", { itemCode: 1234, embedded: "price", price: 445 }],
    ["2201234003463", { itemCode: 1234, embedded: "weight", quantity: 346 }],
    ["2201234012359", { itemCode: 1234, embedded: "weight", quantity: 1235 }],
    // The X digit (3) is read and ignored.
    ["2300123456783", { itemCode: 12, embedded: "price", price: 45678 }],
  ])("reads %s", (code, expected) => {
    expect(readScaleLabel(code, rules)).toEqual({ code, ...expected });
  });

  it.each([
    ["2012345123458", "no rule for 20"],
    ["0401234567893", "a shop's own code, 040–049"],
    ["2101234004457", "a bad check digit"],
    ["210123400445", "12 digits"],
    ["21012340044566", "14 digits"],
    ["21O1234004456", "a letter"],
    [ean("210123400000"), "a zero price"],
    [ean("220123400000"), "a zero weight"],
  ])("refuses %s (%s)", (code) => {
    expect(readScaleLabel(code, rules)).toBeNull();
  });

  it("never reads a 04x code, whatever rules are set", () => {
    const every = SCALE_PREFIXES.map(
      (prefix): ScaleRule => ({
        prefix,
        embedded: "price",
        layout: DEFAULT_SCALE_LAYOUT,
        decimals: 2,
      }),
    );
    for (let n = 0; n < 1000; n++) {
      const code = ean(`04${String(n * 7919).padStart(10, "0")}`);
      expect(readScaleLabel(code, every)).toBeNull();
    }
  });

  it("reads a prefix only by its own rule", () => {
    const only20: ScaleRule[] = [
      { prefix: "20", embedded: "price", layout: DEFAULT_SCALE_LAYOUT, decimals: 2 },
    ];
    expect(readScaleLabel(ean("200123400445"), only20)).toMatchObject({ price: 445 });
    expect(readScaleLabel(ean("210123400445"), only20)).toBeNull();
  });

  it("skips a rule that can't be saved", () => {
    const bad: ScaleRule[] = [{ prefix: "21", embedded: "price", layout: "PPIIII", decimals: 2 }];
    expect(readScaleLabel("2101234004456", bad)).toBeNull();
  });

  it("reads the six-item-digit preset", () => {
    const rule: ScaleRule = {
      prefix: "24",
      embedded: "weight",
      layout: "PPIIIIIIVVVVC",
      decimals: 3,
    };
    expect(readScaleLabel(ean("240012341234"), [rule])).toEqual({
      code: ean("240012341234"),
      itemCode: 1234,
      embedded: "weight",
      quantity: 1234,
    });
  });

  it.each([
    [0, 445, 44_500],
    [1, 445, 4450],
    [2, 445, 445],
  ])("price decimals %i: value %i is %i sen", (decimals, value, expected) => {
    const rule: ScaleRule = {
      prefix: "21",
      embedded: "price",
      layout: DEFAULT_SCALE_LAYOUT,
      decimals,
    };
    const code = ean(`2101234${String(value).padStart(5, "0")}`);
    expect(readScaleLabel(code, [rule])).toMatchObject({ price: expected });
  });

  it.each([
    [0, 3, 3000],
    [1, 35, 3500],
    [2, 346, 3460],
    [3, 346, 346],
  ])("weight decimals %i: value %i is %i thousandths", (decimals, value, expected) => {
    const rule: ScaleRule = {
      prefix: "22",
      embedded: "weight",
      layout: DEFAULT_SCALE_LAYOUT,
      decimals,
    };
    const code = ean(`2201234${String(value).padStart(5, "0")}`);
    expect(readScaleLabel(code, [rule])).toMatchObject({ quantity: expected });
  });

  it("refuses a weight over 1,000 units", () => {
    const rule: ScaleRule = {
      prefix: "22",
      embedded: "weight",
      layout: DEFAULT_SCALE_LAYOUT,
      decimals: 0,
    };
    expect(readScaleLabel(ean("220123401000"), [rule])).toMatchObject({ quantity: 1_000_000 });
    expect(readScaleLabel(ean("220123401001"), [rule])).toBeNull();
  });
});

describe("scaleRuleProblem and scaleRulesProblem", () => {
  const good: ScaleRule = {
    prefix: "21",
    embedded: "price",
    layout: DEFAULT_SCALE_LAYOUT,
    decimals: 2,
  };

  it.each([
    [{ prefix: "30" }, "prefix"],
    [{ prefix: "04" }, "prefix"],
    [{ prefix: "2" }, "prefix"],
    [{ embedded: "both" }, "embedded"],
    [{ layout: "PPIIIIIIIVVVVC" }, "layout"], // 14 letters
    [{ layout: "PIIIIIIVVVVVC" }, "layout"], // one P
    [{ layout: "PPIIIXXVVVVVC" }, "layout"], // two X
    [{ layout: "PPVVVVVIIIIIC" }, "layout"], // V before I
    [{ layout: "PPIIIIIIIVVVC" }, "layout"], // three V
    [{ layout: "PPVVVVVVVVVVC" }, "layout"], // no I
    [{ layout: "PPIIIIIVVVVVV" }, "layout"], // no C
    [{ decimals: 3 }, "decimals"],
    [{ decimals: -1 }, "decimals"],
    [{ decimals: 1.5 }, "decimals"],
    [{ embedded: "weight", decimals: 4 }, "decimals"],
  ])("refuses %j (%s)", (change, problem) => {
    expect(scaleRuleProblem({ ...good, ...change } as ScaleRule)).toBe(problem);
  });

  it("takes weight decimals up to 3", () => {
    expect(scaleRuleProblem({ ...good, embedded: "weight", decimals: 3 })).toBeUndefined();
  });

  it("refuses two rules for one prefix, or any bad rule", () => {
    expect(scaleRulesProblem([])).toBeUndefined();
    expect(scaleRulesProblem(rules)).toBeUndefined();
    expect(scaleRulesProblem([good, { ...good, embedded: "weight", decimals: 3 }])).toBe(
      "duplicatePrefix",
    );
    expect(scaleRulesProblem([good, { ...good, prefix: "19" }])).toBe("prefix");
  });
});

describe("estimateQuantity", () => {
  it("divides a label's price by the price per unit, half up, in thousandths", () => {
    expect(estimateQuantity(sen(445), sen(1290))).toBe(345);
    expect(estimateQuantity(sen(250), sen(998))).toBe(251);
  });

  it("gives nothing for a zero price per unit or an estimate out of range", () => {
    expect(estimateQuantity(sen(445), sen(0))).toBeUndefined();
    expect(estimateQuantity(sen(0), sen(1290))).toBeUndefined();
    expect(estimateQuantity(sen(100_000_000), sen(1))).toBeUndefined();
  });
});
