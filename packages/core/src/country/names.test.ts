import { describe, expect, it } from "vitest";
import { taxCodeName } from "./names";

const sst = {
  name: "Sales and Service Tax 6%",
  names: { ms: "Cukai Jualan dan Perkhidmatan 6%", "zh-Hans": "销售与服务税 6%" },
};

describe("taxCodeName", () => {
  it("gives the name in the reader's language", () => {
    expect(taxCodeName(sst, "ms")).toBe("Cukai Jualan dan Perkhidmatan 6%");
    expect(taxCodeName(sst, "zh-Hans")).toBe("销售与服务税 6%");
  });

  it("falls back to the pack's own name for English, an unknown language or no translations", () => {
    expect(taxCodeName(sst, "en")).toBe("Sales and Service Tax 6%");
    expect(taxCodeName(sst, "ta")).toBe("Sales and Service Tax 6%");
    expect(taxCodeName({ name: "Exempt" }, "ms")).toBe("Exempt");
  });
});
