import { describe, expect, it } from "vitest";
import { measureFormOf, readMeasureForm } from "./product-measure";

describe("the product form's sold by, tare and scale code", () => {
  it("starts from the product, or a new item sold by the piece", () => {
    expect(measureFormOf(null)).toEqual({ unit: null, tare: "", scaleCode: "" });
    expect(measureFormOf({ unit: "kg", tare: 15, scaleCode: 101 })).toEqual({
      unit: "kg",
      tare: "0.015",
      scaleCode: "101",
    });
    expect(measureFormOf({ unit: null, tare: 0, scaleCode: null }).tare).toBe("");
  });

  it("reads tare in the unit and a scale code, empty for none", () => {
    expect(readMeasureForm({ unit: "kg", tare: "0,015", scaleCode: "0101" })).toEqual({
      ok: true,
      unit: "kg",
      tare: 15,
      scaleCode: 101,
    });
    expect(readMeasureForm({ unit: "m", tare: "", scaleCode: " " })).toEqual({
      ok: true,
      unit: "m",
      tare: 0,
      scaleCode: null,
    });
    // An item sold by the piece has no tare, whatever was left in the field.
    expect(readMeasureForm({ unit: null, tare: "abc", scaleCode: "7" })).toEqual({
      ok: true,
      unit: null,
      tare: 0,
      scaleCode: 7,
    });
  });

  it("says which field is wrong", () => {
    expect(readMeasureForm({ unit: "kg", tare: "0.0155", scaleCode: "" })).toEqual({
      ok: false,
      field: "tare",
    });
    for (const scaleCode of ["0", "1000000", "12a", "-3", "1.5"]) {
      expect(readMeasureForm({ unit: "kg", tare: "", scaleCode })).toEqual({
        ok: false,
        field: "scaleCode",
      });
    }
    expect(readMeasureForm({ unit: "kg", tare: "", scaleCode: "999999" }).ok).toBe(true);
  });
});
