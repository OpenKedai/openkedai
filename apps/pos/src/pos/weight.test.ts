import { MAX_MEASURED_QUANTITY } from "@openkedai/core";
import type { Modifier, Product } from "@openkedai/db";
import { describe, expect, it } from "vitest";
import { fakeScale, weightFromScale } from "./scale";
import { choosesAfterWeighing, measuredLine, readWeight, weighedAmount } from "./weight";

const prawns = {
  id: "prawns",
  name: "Prawns",
  price: 1290,
  taxCode: "NT",
  unit: "kg",
  tare: 15,
} as Product;
const bread = { ...prawns, id: "bread", name: "Bread", price: 650, unit: null, tare: 0 } as Product;
const ice = { id: "ice", name: "Ice", price: 50, per: "unit" } as Modifier;

describe("readWeight", () => {
  const net = { tare: 0, gross: false };

  it.each([
    ["0.346", 346],
    ["0,346", 346],
    [" 1.5 ", 1500],
    ["2", 2000],
    [".25", 250],
    ["3.", 3000],
    ["1000", MAX_MEASURED_QUANTITY],
  ])("reads %j as %i thousandths", (text, quantity) => {
    expect(readWeight(text, net)).toEqual({ ok: true, quantity });
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["abc", "format"],
    ["1.2.3", "format"],
    ["0.0005", "format"],
    ["-1", "format"],
    ["1e3", "format"],
    [".", "format"],
    ["１.５", "format"],
    ["0", "zero"],
    ["0.000", "zero"],
    [",0", "zero"],
    ["1000.001", "tooMuch"],
    ["99999", "tooMuch"],
  ])("refuses %j: %s", (text, reason) => {
    expect(readWeight(text, net)).toEqual({ ok: false, reason });
  });

  it("takes the container's tare off a gross reading, and refuses no more than the container", () => {
    expect(readWeight("0.361", { tare: 15, gross: true })).toEqual({ ok: true, quantity: 346 });
    expect(readWeight("0.361", { tare: 15, gross: false })).toEqual({ ok: true, quantity: 361 });
    expect(readWeight("0.015", { tare: 15, gross: true })).toEqual({
      ok: false,
      reason: "belowTare",
    });
    expect(readWeight("0.361", { tare: 0, gross: true })).toEqual({ ok: true, quantity: 361 });
  });
});

describe("weighedAmount", () => {
  it("is core's amount: half up once, modifiers once for the line", () => {
    // W1: 0.346 kg × RM12.90/kg = 446.34 sen → 446; 0.250 kg × RM9.98 = 249.5 → 250.
    expect(weighedAmount(prawns, 346, [])).toBe(446);
    expect(weighedAmount({ ...prawns, price: 998 }, 250, [])).toBe(250);
    expect(weighedAmount(prawns, 346, [ice])).toBe(496);
    expect(weighedAmount(bread, 2, [ice])).toBe(1400);
  });
});

describe("measuredLine", () => {
  it("writes the unit, a tare only when taken, and options once per line", () => {
    expect(measuredLine(prawns, 346, [ice], 15)).toEqual({
      unit: "kg",
      tare: 15,
      modifiers: [{ modifierId: "ice", name: "Ice", price: 50, per: "line" }],
    });
    expect(measuredLine(prawns, 346, [], 0)).toEqual({ unit: "kg", modifiers: [] });
    expect(measuredLine(bread, 3, [ice], 15)).toEqual({
      modifiers: [{ modifierId: "ice", name: "Ice", price: 50 }],
    });
  });

  it("refuses a weight that is zero, past 1,000 kg or not whole thousandths", () => {
    expect(() => measuredLine(prawns, 0, [])).toThrow(RangeError);
    expect(() => measuredLine(prawns, MAX_MEASURED_QUANTITY + 1, [])).toThrow(RangeError);
    expect(() => measuredLine(prawns, 1.5, [])).toThrow(RangeError);
    expect(measuredLine(prawns, MAX_MEASURED_QUANTITY, []).unit).toBe("kg");
  });
});

describe("the scale seam", () => {
  it("reads a settled reading in the product's unit, net of tare when asked", async () => {
    const scale = fakeScale([
      { gross: 361, unit: "kg", stable: false },
      { gross: 361, unit: "kg", stable: true },
    ]);
    expect(weightFromScale(await scale.read(), prawns, true)).toEqual({
      ok: false,
      reason: "unstable",
    });
    const settled = await scale.read();
    expect(weightFromScale(settled, prawns, true)).toEqual({ ok: true, quantity: 346 });
    expect(weightFromScale(settled, prawns, false)).toEqual({ ok: true, quantity: 361 });
    // The last reading repeats.
    expect((await scale.read()).stable).toBe(true);
  });

  it("refuses another unit, zero, past the cap and no more than the container", async () => {
    const at = (gross: number, unit: "kg" | "m" = "kg") => ({ gross, unit, stable: true });
    expect(weightFromScale(at(500, "m"), prawns, false)).toEqual({
      ok: false,
      reason: "otherUnit",
    });
    expect(weightFromScale(at(0), prawns, false)).toEqual({ ok: false, reason: "zero" });
    expect(weightFromScale(at(MAX_MEASURED_QUANTITY + 1), prawns, false)).toEqual({
      ok: false,
      reason: "tooMuch",
    });
    expect(weightFromScale(at(10), prawns, true)).toEqual({ ok: false, reason: "belowTare" });
    await expect(fakeScale([]).read()).rejects.toThrow("no reading");
  });
});

describe("choosesAfterWeighing", () => {
  const groups = [
    { id: "sauce", minSelect: 1 },
    { id: "extras", minSelect: 0 },
  ];
  it("goes on to the item sheet for a required option on a shop, any option on a café", () => {
    const with_ = (ids: string[]) => ({ modifierGroupIds: ids });
    expect(choosesAfterWeighing(with_(["sauce"]), groups, true)).toBe(true);
    expect(choosesAfterWeighing(with_(["extras"]), groups, true)).toBe(false);
    expect(choosesAfterWeighing(with_(["extras"]), groups, false)).toBe(true);
    expect(choosesAfterWeighing(with_([]), groups, false)).toBe(false);
  });
});
