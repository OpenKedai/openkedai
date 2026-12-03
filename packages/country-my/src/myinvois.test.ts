import type { BusinessProfile } from "@openkedai/core";
import { describe, expect, it } from "vitest";
import { malaysia } from "./index";
import { MSIC_CODES, msicActivity } from "./msic";
import {
  checkBusinessProfile,
  emptyBusinessProfile,
  MYINVOIS_TAX_TYPES,
  myInvois,
  myInvoisPhone,
  paymentModeFor,
  taxTypeFor,
  tidyBusinessProfile,
} from "./myinvois";

const profile = (changes: Partial<BusinessProfile> = {}): BusinessProfile => ({
  legalName: "Kedai Kopi Aminah Sdn. Bhd.",
  tin: "C12345678900",
  idType: "BRN",
  idNumber: "202001234567",
  activityCode: "56302",
  activity: "Coffee shops",
  email: "",
  address: {
    lines: ["12 Jalan Bunga Raya", "Taman Melati"],
    city: "Kuala Lumpur",
    postcode: "50250",
    state: "14",
    country: "MYS",
  },
  taxTypes: {},
  ...changes,
});
const outlet = { phone: "03-1234 5678", taxRegistrationNumber: "W10-1808-32000123" };

describe("MyInvois codes", () => {
  it("gives every tax code in the pack a tax type", () => {
    for (const code of malaysia.taxCodes) {
      const tax = taxTypeFor(code.code);
      expect(tax, code.code).toBeDefined();
      expect(MYINVOIS_TAX_TYPES).toContain(tax?.type);
      // An exemption needs its reason on the e-invoice.
      if (tax?.type === "E") expect(tax.exemption).toBeTruthy();
    }
    expect(taxTypeFor("SR6")).toEqual({ type: "02" });
    expect(taxTypeFor("NT")).toEqual({ type: "06" });
  });

  it("applies an outlet's overrides, keeping an exemption's reason", () => {
    expect(taxTypeFor("SR8", { SR8: "01" })).toEqual({ type: "01" });
    expect(taxTypeFor("ZR", { ZR: "06" })).toEqual({ type: "06" });
    expect(taxTypeFor("EX", { EX: "E" })).toEqual({ type: "E", exemption: "Exempt supply" });
    expect(taxTypeFor("SR6", { SR6: "E" })).toEqual({ type: "E", exemption: "Exempt supply" });
    expect(taxTypeFor("SR6", { SR6: "99" })).toBeUndefined();
    expect(taxTypeFor("XX")).toBeUndefined();
  });

  it("maps payment methods to payment modes", () => {
    expect(paymentModeFor("cash")).toBe("01");
    expect(paymentModeFor("card")).toBe("04");
    expect(paymentModeFor("qr")).toBe("03");
    expect(paymentModeFor("ewallet")).toBe("06");
    expect(paymentModeFor("other")).toBe("08");
    expect(paymentModeFor("barter")).toBe("08");
  });

  it("knows the MSIC codes, states and units", () => {
    expect(MSIC_CODES.size).toBeGreaterThan(1000);
    expect(msicActivity("56302")).toBe("Coffee shops");
    expect(msicActivity(" 56101 ")).toBe("Restaurants and restaurant cum night clubs");
    expect(msicActivity("99999")).toBeUndefined();
    for (const code of myInvois.suggestedMsic) expect(msicActivity(code), code).toBeDefined();
    expect(myInvois.states).toHaveLength(16);
    expect(myInvois.units.map(([code]) => code)).toContain(myInvois.defaultUnit);
  });

  it("turns a Malaysian phone number into the international form", () => {
    expect(myInvoisPhone("03-1234 5678")).toBe("+60312345678");
    expect(myInvoisPhone("012-345 6789")).toBe("+60123456789");
    expect(myInvoisPhone("+60 12-345 6789")).toBe("+60123456789");
    expect(myInvoisPhone("(03) 1234.5678")).toBe("+60312345678");
    expect(myInvoisPhone("12345")).toBeUndefined();
    expect(myInvoisPhone("call us")).toBeUndefined();
  });
});

describe("checkBusinessProfile", () => {
  it("accepts a complete profile", () => {
    expect(checkBusinessProfile(profile(), outlet)).toEqual([]);
    expect(
      checkBusinessProfile(
        profile({ idType: "NRIC", idNumber: "900101-14-5678", email: "owner@example.my" }),
        { phone: "+60123456789", taxRegistrationNumber: null },
      ),
    ).toEqual([]);
  });

  it("lists every missing field of an empty profile", () => {
    expect(
      checkBusinessProfile(emptyBusinessProfile(), { phone: "", taxRegistrationNumber: null }),
    ).toEqual([
      { field: "legalName", problem: "required" },
      { field: "tin", problem: "required" },
      { field: "idNumber", problem: "required" },
      { field: "activityCode", problem: "required" },
      { field: "activity", problem: "required" },
      { field: "phone", problem: "required" },
      { field: "addressLine", problem: "required" },
      { field: "city", problem: "required" },
      { field: "postcode", problem: "required" },
      { field: "state", problem: "required" },
    ]);
  });

  it("checks formats, lengths and codes", () => {
    const bad = profile({
      legalName: "x".repeat(301),
      tin: "12345678900",
      idType: "NRIC",
      idNumber: "9001011456",
      activityCode: "99999",
      email: "owner@",
      address: {
        lines: ["12 Jalan Bunga Raya", "y".repeat(151), "z", "one too many"],
        city: "Kuala Lumpur",
        postcode: "5025",
        state: "17",
        country: "MYS",
      },
      taxTypes: { SR8: "03" },
    });
    expect(
      checkBusinessProfile(bad, { phone: "12345", taxRegistrationNumber: "W".repeat(36) }),
    ).toEqual([
      { field: "legalName", problem: "tooLong" },
      { field: "tin", problem: "format" },
      { field: "idNumber", problem: "format" },
      { field: "activityCode", problem: "unknown" },
      { field: "email", problem: "format" },
      { field: "phone", problem: "format" },
      { field: "sst", problem: "tooLong" },
      { field: "addressLine", problem: "tooLong" },
      { field: "postcode", problem: "format" },
      { field: "state", problem: "unknown" },
      { field: "taxTypes", problem: "unknown" },
    ]);
    expect(checkBusinessProfile(profile({ idType: "SSM" }), outlet)).toEqual([
      { field: "idNumber", problem: "format" },
    ]);
  });

  it("tidies a profile as typed", () => {
    const typed = profile({
      legalName: "  Kedai Kopi Aminah Sdn. Bhd. ",
      tin: " c12345678900",
      address: {
        lines: [" 12 Jalan Bunga Raya ", "  ", "Taman Melati"],
        city: " Kuala Lumpur",
        postcode: "50250 ",
        state: "14",
        country: "MY",
      },
      taxTypes: { SR8: "01", SR6: "" },
    });
    expect(tidyBusinessProfile(typed)).toEqual(
      profile({
        address: { ...profile().address, lines: ["12 Jalan Bunga Raya", "Taman Melati"] },
        taxTypes: { SR8: "01" },
      }),
    );
    expect(
      tidyBusinessProfile({ ...typed, address: { ...typed.address, lines: [] } }).address.lines,
    ).toEqual([""]);
  });
});
