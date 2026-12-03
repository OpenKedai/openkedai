import { describe, expect, it } from "vitest";
import pack from "../../../country-my/data/pack.json";
import { parseCountryPack } from "../country";
import { newProductDefaults } from "./defaults";

const my = parseCountryPack(pack);

describe("newProductDefaults", () => {
  it("gives a restaurant product a kitchen ticket and service charge", () => {
    expect(newProductDefaults(my, "restaurant")).toEqual({
      taxCode: "SR6",
      serviceCharge: true,
      sendToKitchen: true,
    });
  });

  it("gives a retail product the pack's retail tax code and neither", () => {
    expect(newProductDefaults(my, "retail")).toEqual({
      taxCode: "NT",
      serviceCharge: false,
      sendToKitchen: false,
    });
  });
});
