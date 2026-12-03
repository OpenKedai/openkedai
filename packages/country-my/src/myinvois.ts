import type { BusinessProfile, PaymentMethod } from "@openkedai/core";
import data from "../data/myinvois.json";
import { msicActivity } from "./msic";

/** A MyInvois tax type: `01` sales tax, `02` service tax, `06` not applicable, `E` exemption. */
export type MyInvoisTaxType = "01" | "02" | "06" | "E";
export const MYINVOIS_TAX_TYPES: readonly MyInvoisTaxType[] = ["01", "02", "06", "E"];

export type MyInvoisTax = { type: MyInvoisTaxType; exemption?: string };

/** How a business is registered with LHDN. */
export type MyInvoisIdType = "BRN" | "NRIC" | "PASSPORT" | "ARMY";
export const MYINVOIS_ID_TYPES: readonly MyInvoisIdType[] = ["BRN", "NRIC", "PASSPORT", "ARMY"];

/**
 * LHDN's MyInvois codes as OpenKedai uses them (`data/myinvois.json`). The tax types per tax
 * code and the payment modes per method are defaults; a tax adviser may change the tax types
 * for an outlet (`BusinessProfile.taxTypes`).
 */
export const myInvois = data as unknown as {
  source: string;
  taxTypes: Record<string, MyInvoisTax>;
  taxTypeNames: Record<MyInvoisTaxType, string>;
  paymentModes: Record<PaymentMethod, string>;
  classification: { sale: string; consolidated: string; voucher: string };
  defaultUnit: string;
  units: [code: string, name: string][];
  states: [code: string, name: string][];
  generalTins: {
    consumer: string;
    foreignBuyer: string;
    foreignSupplier: string;
    government: string;
  };
  suggestedMsic: string[];
};

const STATES = new Set(myInvois.states.map(([code]) => code));

/** The MyInvois tax type for one of the pack's tax codes, after the outlet's overrides. */
export function taxTypeFor(
  taxCode: string,
  overrides: Record<string, string> = {},
): MyInvoisTax | undefined {
  const base = myInvois.taxTypes[taxCode];
  const override = overrides[taxCode];
  if (!override) return base;
  if (!isTaxType(override)) return undefined;
  if (override !== "E") return { type: override };
  return { type: "E", exemption: base?.exemption ?? "Exempt supply" };
}

/** The MyInvois payment mode for a payment method (`08` others when unknown). */
export function paymentModeFor(method: string): string {
  return myInvois.paymentModes[method as PaymentMethod] ?? "08";
}

/** A phone number as MyInvois takes it (`+60312345678`), or undefined if it can't be one. */
export function myInvoisPhone(phone: string): string | undefined {
  const compact = phone.replace(/[\s\-().]/g, "");
  const international = compact.startsWith("0") ? `+6${compact}` : compact;
  return /^\+?\d{8,19}$/.test(international) ? international : undefined;
}

/** What's wrong with one field of a business profile: the UI shows it beside the field. */
export type ProfileProblem = {
  field:
    | "legalName"
    | "tin"
    | "idNumber"
    | "activityCode"
    | "activity"
    | "email"
    | "phone"
    | "sst"
    | "addressLine"
    | "city"
    | "postcode"
    | "state"
    | "taxTypes";
  problem: "required" | "tooLong" | "format" | "unknown";
};

/**
 * Checks a business profile against MyInvois's rules for a supplier (Guideline v4.8,
 * Appendix 1). Empty means an e-invoice can be built from it. The phone and SST number are the
 * outlet's own fields.
 */
export function checkBusinessProfile(
  profile: BusinessProfile,
  outlet: { phone: string; taxRegistrationNumber: string | null },
): ProfileProblem[] {
  const problems: ProfileProblem[] = [];
  const add = (field: ProfileProblem["field"], problem: ProfileProblem["problem"]) =>
    problems.push({ field, problem });
  const text = (field: ProfileProblem["field"], value: string, max: number, required = true) => {
    const trimmed = value.trim();
    if (!trimmed) {
      if (required) add(field, "required");
      return false;
    }
    if (trimmed.length > max) {
      add(field, "tooLong");
      return false;
    }
    return true;
  };

  text("legalName", profile.legalName, 300);
  if (text("tin", profile.tin, 14) && !/^[A-Z]{1,2}\d{6,13}$/.test(profile.tin.trim()))
    add("tin", "format");
  if (text("idNumber", profile.idNumber, 30) && !idNumberFits(profile.idType, profile.idNumber))
    add("idNumber", "format");
  if (text("activityCode", profile.activityCode, 5) && !msicActivity(profile.activityCode))
    add("activityCode", "unknown");
  text("activity", profile.activity, 300);
  if (
    text("email", profile.email, 320, false) &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())
  )
    add("email", "format");
  if (!outlet.phone.trim()) add("phone", "required");
  else if (!myInvoisPhone(outlet.phone)) add("phone", "format");
  if ((outlet.taxRegistrationNumber ?? "").length > 35) add("sst", "tooLong");

  const { address } = profile;
  const [first = "", ...rest] = address.lines;
  text("addressLine", first, 150);
  if (rest.length > 2 || rest.some((line) => line.trim().length > 150))
    add("addressLine", "tooLong");
  text("city", address.city, 50);
  if (text("postcode", address.postcode, 5) && !/^\d{5}$/.test(address.postcode.trim()))
    add("postcode", "format");
  if (!address.state) add("state", "required");
  else if (!STATES.has(address.state)) add("state", "unknown");

  if (Object.values(profile.taxTypes).some((type) => !isTaxType(type))) add("taxTypes", "unknown");
  return problems;
}

function isTaxType(value: string): value is MyInvoisTaxType {
  return (MYINVOIS_TAX_TYPES as readonly string[]).includes(value);
}

function idNumberFits(type: string, value: string): boolean {
  const trimmed = value.trim();
  if (type === "NRIC") return /^\d{12}$/.test(trimmed.replace(/-/g, ""));
  if (!(MYINVOIS_ID_TYPES as readonly string[]).includes(type)) return false;
  return /^[A-Za-z0-9-]{3,30}$/.test(trimmed);
}

/** A profile as typed, tidied for storing: trimmed, TIN in capitals, no empty extra lines. */
export function tidyBusinessProfile(profile: BusinessProfile): BusinessProfile {
  const [first = "", ...rest] = profile.address.lines.map((line) => line.trim());
  return {
    legalName: profile.legalName.trim(),
    tin: profile.tin.trim().toUpperCase(),
    idType: profile.idType,
    idNumber: profile.idNumber.trim(),
    activityCode: profile.activityCode.trim(),
    activity: profile.activity.trim(),
    email: profile.email.trim(),
    address: {
      lines: [first, ...rest.filter(Boolean)],
      city: profile.address.city.trim(),
      postcode: profile.address.postcode.trim(),
      state: profile.address.state,
      country: "MYS",
    },
    taxTypes: Object.fromEntries(Object.entries(profile.taxTypes).filter(([, type]) => type)),
  };
}

/** A profile with nothing filled in, for a form to start from. */
export function emptyBusinessProfile(): BusinessProfile {
  return {
    legalName: "",
    tin: "",
    idType: "BRN",
    idNumber: "",
    activityCode: "",
    activity: "",
    email: "",
    address: { lines: [""], city: "", postcode: "", state: "", country: "MYS" },
    taxTypes: {},
  };
}
