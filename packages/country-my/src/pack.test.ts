import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import pack from "../data/pack.json";
import schema from "../schema/country-pack.schema.json";
import { malaysia } from "./index";

describe("Malaysia country pack", () => {
  it("matches the country pack JSON schema", () => {
    const validate = new Ajv2020({ allErrors: true }).compile(schema);
    expect(validate(pack), JSON.stringify(validate.errors, null, 2)).toBe(true);
  });

  it("loads through core's validator", () => {
    expect(malaysia.currency).toEqual({ code: "MYR", symbol: "RM", minorUnits: 2 });
    expect(malaysia.unregisteredTaxCode).toBe("NT");
    expect(malaysia.serviceCharge).toEqual({
      defaultRateBasisPoints: 1000,
      taxable: false,
      base: "before_tax",
      channels: ["dine_in"],
    });
  });

  it("starts restaurant products on SR6 and retail products on NT (ADR 0038)", () => {
    expect(malaysia.productDefaults).toEqual({
      restaurant: { taxCode: "SR6" },
      retail: { taxCode: "NT" },
    });
  });

  it("has the SST rates", () => {
    const rates = Object.fromEntries(
      malaysia.taxCodes.map((code) => [code.code, code.rateBasisPoints]),
    );
    expect(rates).toEqual({ SR6: 600, SR8: 800, ZR: 0, EX: 0, NT: 0 });
  });

  it("names every tax code in Malay and Chinese for the screens (the app's languages)", () => {
    for (const code of malaysia.taxCodes) {
      expect(Object.keys(code.names ?? {}).sort(), code.code).toEqual(["ms", "zh-Hans"]);
    }
    const sst = malaysia.taxCodes.find((code) => code.code === "SR6");
    expect(sst?.names?.ms).toBe("Cukai Jualan dan Perkhidmatan 6%");
  });
});
