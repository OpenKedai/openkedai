import { describe, expect, it } from "vitest";
import { withTypedCode } from "./product-codes";

describe("a barcode typed into the product form", () => {
  it("adds it normalised, so a UPC-A shows as its EAN-13", () => {
    expect(withTypedCode(["4006381333931"], "036000291452")).toEqual({
      ok: true,
      codes: ["4006381333931", "0036000291452"],
    });
  });

  it("keeps the list as it is when the field is empty or the code is already there", () => {
    expect(withTypedCode(["4006381333931"], "  ")).toEqual({ ok: true, codes: ["4006381333931"] });
    expect(withTypedCode(["0036000291452"], "036000291452")).toEqual({
      ok: true,
      codes: ["0036000291452"],
    });
  });

  it("says why a code can't be added", () => {
    expect(withTypedCode([], "4006381333932")).toEqual({ ok: false, reason: "checkDigit" });
    expect(withTypedCode([], "x".repeat(49))).toEqual({ ok: false, reason: "tooLong" });
  });
});
