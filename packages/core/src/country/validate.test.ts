import { describe, expect, it } from "vitest";
import pack from "../../../country-my/data/pack.json";
import { CountryPackError, parseCountryPack } from "./validate";

const clone = (): Record<string, unknown> => structuredClone(pack) as Record<string, unknown>;

function errorsFor(data: unknown): string[] {
  try {
    parseCountryPack(data);
  } catch (error) {
    if (error instanceof CountryPackError) return error.problems;
    throw error;
  }
  return [];
}

describe("parseCountryPack", () => {
  it("accepts the Malaysia pack", () => {
    const parsed = parseCountryPack(pack);
    expect(parsed.country).toBe("MY");
    expect(parsed.taxCodes.map((code) => code.code)).toEqual(["SR6", "SR8", "ZR", "EX", "NT"]);
    expect(parsed.cashRounding.increment).toBe(5);
  });

  it("rejects a value that is not an object", () => {
    expect(errorsFor(null)).toEqual(["pack: expected an object"]);
    expect(errorsFor([])).toEqual(["pack: expected an object"]);
  });

  it("reports every problem with its path", () => {
    const data = clone();
    data.country = "Malaysia";
    data.currency = { code: "MYR", symbol: "", minorUnits: 2.5 };
    data.cashRounding = { increment: 0 };
    data.receipt = { requiredFields: ["total", 3], taxRegistrationLabel: "SST No." };
    expect(errorsFor(data)).toEqual([
      "country: expected a two-letter country code",
      "currency.symbol: expected a non-empty string",
      "currency.minorUnits: expected an integer from 0 to 4",
      "cashRounding.increment: expected an integer from 1 to 1000",
      "receipt.requiredFields[1]: expected a non-empty string",
    ]);
  });

  it("checks tax codes", () => {
    const data = clone();
    data.taxCodes = [
      { code: "SR6", kind: "standard", rateBasisPoints: 0, name: "No rate" },
      { code: "ZR", kind: "zero", rateBasisPoints: 100, name: "Zero with a rate" },
      { code: "ZR", kind: "levy", rateBasisPoints: 0, name: "Duplicate", description: 1 },
      "SR8",
    ];
    data.unregisteredTaxCode = "NT";
    expect(errorsFor(data)).toEqual([
      "taxCodes[0].rateBasisPoints: a standard tax code needs a rate above 0",
      "taxCodes[1].rateBasisPoints: a zero kind tax code must have rate 0",
      "taxCodes[2].kind: expected one of standard, zero, exempt, not_taxable",
      "taxCodes[2].description: expected a string",
      "taxCodes[2].code: duplicate tax code ZR",
      "taxCodes[3]: expected an object",
      "unregisteredTaxCode: NT is not one of the tax codes",
      "productDefaults.retail.taxCode: NT is not one of the tax codes",
    ]);
  });

  it("checks tax code names in other languages", () => {
    const data = clone();
    const codes = data.taxCodes as Record<string, unknown>[];
    codes[0] = { ...codes[0], names: { ms: "Cukai", "zh-Hans": "" } };
    codes[1] = { ...codes[1], names: { "not a tag": "x", en: 3 } };
    codes[2] = { ...codes[2], names: ["Kadar sifar"] };
    expect(errorsFor(data)).toEqual([
      'taxCodes[0].names["zh-Hans"]: expected a non-empty string',
      'taxCodes[1].names["not a tag"]: expected a language tag such as ms or zh-Hans',
      'taxCodes[1].names["en"]: expected a non-empty string',
      "taxCodes[2].names: expected an object of names by language",
    ]);
  });

  it("checks service charge and required sections", () => {
    const data = clone();
    data.serviceCharge = {
      defaultRateBasisPoints: 20000,
      taxable: true,
      base: "gross",
      channels: ["kiosk"],
    };
    delete data.receipt;
    data.taxCodes = "SR6";
    expect(errorsFor(data)).toEqual([
      "taxCodes: expected a non-empty array",
      "unregisteredTaxCode: NT is not one of the tax codes",
      "serviceCharge.defaultRateBasisPoints: expected an integer from 0 to 10000",
      "serviceCharge.taxable: only untaxed service charge is supported",
      "serviceCharge.base: expected one of before_tax, after_tax",
      "serviceCharge.channels[0]: expected one of dine_in, takeaway, delivery, retail",
      "productDefaults.restaurant.taxCode: SR6 is not one of the tax codes",
      "productDefaults.retail.taxCode: NT is not one of the tax codes",
      "receipt: expected an object",
    ]);
  });

  it("reports missing sections and malformed values", () => {
    const data = clone();
    data.currency = { code: "RM", symbol: "RM", minorUnits: 2 };
    data.taxCodes = [
      { code: 6, kind: "zero", rateBasisPoints: 0, name: "Bad code" },
      { code: "X1", kind: "standard", rateBasisPoints: "6%", name: "Rate as text" },
      ...pack.taxCodes,
    ];
    data.serviceCharge = {
      defaultRateBasisPoints: 1000,
      taxable: false,
      base: "before_tax",
      channels: "dine_in",
    };
    delete data.cashRounding;
    expect(errorsFor(data)).toEqual([
      "currency.code: expected a three-letter currency code",
      "taxCodes[0].code: expected up to 16 capital letters, digits or underscores",
      "taxCodes[1].rateBasisPoints: expected an integer from 0 to 10000",
      "serviceCharge.channels: expected an array",
      "cashRounding: expected an object",
    ]);

    delete data.currency;
    delete data.serviceCharge;
    expect(errorsFor(data)).toEqual([
      "currency: expected an object",
      "taxCodes[0].code: expected up to 16 capital letters, digits or underscores",
      "taxCodes[1].rateBasisPoints: expected an integer from 0 to 10000",
      "serviceCharge: expected an object",
      "cashRounding: expected an object",
    ]);
  });

  it("checks the product defaults per register mode", () => {
    const data = clone();
    expect(parseCountryPack(data).productDefaults).toEqual({
      restaurant: { taxCode: "SR6" },
      retail: { taxCode: "NT" },
    });
    data.productDefaults = { restaurant: { taxCode: "GST" }, retail: "NT" };
    expect(errorsFor(data)).toEqual([
      "productDefaults.restaurant.taxCode: GST is not one of the tax codes",
      "productDefaults.retail.taxCode: undefined is not one of the tax codes",
    ]);
    delete data.productDefaults;
    expect(errorsFor(data)).toEqual(["productDefaults: expected an object"]);
  });
});
