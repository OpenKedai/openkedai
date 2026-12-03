import { type BusinessProfile, type ConsolidatedDay, sen } from "@openkedai/core";
import type { ConsolidatedInvoiceInput } from "./consolidated";

/**
 * Inputs whose consolidated e-invoices are kept in `fixtures/consolidated-invoices.json`, as
 * built before the package's API was tidied: the document must stay the same to the byte.
 */
const profile: BusinessProfile = {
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
};

const day = (date: string, series = "KL1-T1"): ConsolidatedDay => ({
  series,
  date,
  receipts: { first: `${series}-0001`, last: `${series}-0153`, count: 153 },
  taxes: [
    { code: "NT", kind: "not_taxable", rateBasisPoints: 0, amount: sen(500), tax: sen(0) },
    { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: sen(161000), tax: sen(9660) },
    { code: "ZR", kind: "zero", rateBasisPoints: 0, amount: sen(1200), tax: sen(0) },
  ],
  serviceCharge: sen(16100),
  rounding: sen(-3),
});

const base: ConsolidatedInvoiceInput = {
  id: "KL1-CON-202610-1",
  issuedAt: new Date("2026-11-03T01:30:05.123Z"),
  period: { from: "2026-10-01", to: "2026-10-31" },
  days: [day("2026-10-01"), day("2026-10-02")],
  supplier: { profile, phone: "03-1234 5678", sstNumber: "W10-1808-32000123" },
};

export const goldenInputs: Record<string, ConsolidatedInvoiceInput> = {
  "two days, service charge and rounding": base,
  "no service charge or rounding, email, no SST number, SR6 as sales tax": {
    ...base,
    days: [{ ...day("2026-10-01"), serviceCharge: sen(0), rounding: sen(0) }],
    supplier: {
      ...base.supplier,
      sstNumber: null,
      profile: { ...profile, email: "owner@example.my", taxTypes: { SR6: "01" } },
    },
  },
  "SR8, EX, an unknown code, overrides to E and an unknown type, refunds netted": {
    ...base,
    id: "KL1-CON-202609-1-2",
    issuedAt: new Date("2026-10-05T23:59:59.999Z"),
    period: { from: "2026-09-01", to: "2026-09-30" },
    days: [
      {
        series: "KL1-T2",
        date: "2026-09-30",
        receipts: { first: "KL1-T2-0007", last: "KL1-T2-0007", count: 1 },
        taxes: [
          { code: "SR8", kind: "standard", rateBasisPoints: 800, amount: sen(1999), tax: sen(160) },
          { code: "EX", kind: "exempt", rateBasisPoints: 0, amount: sen(-250), tax: sen(0) },
          { code: "XX", kind: "standard", rateBasisPoints: 1000, amount: sen(100), tax: sen(10) },
          { code: "NT", kind: "not_taxable", rateBasisPoints: 0, amount: sen(5), tax: sen(0) },
          { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: sen(-1), tax: sen(0) },
        ],
        serviceCharge: sen(-35),
        rounding: sen(2),
      },
      { ...day("2026-09-30", "KL1-T3"), taxes: [] },
    ],
    supplier: {
      phone: "+60 12-345 6789",
      sstNumber: "",
      profile: {
        ...profile,
        idType: "NRIC",
        idNumber: "900101145678",
        tin: "IG12345678901",
        activity: "",
        email: "kedai@example.my",
        address: {
          lines: ["Lot 3, Jalan Satu", "Kampung Baru", "Seksyen 7"],
          city: "Shah Alam",
          postcode: "40000",
          state: "10",
          country: "MYS",
        },
        taxTypes: { NT: "E", SR6: "99" },
      },
    },
  },
};
