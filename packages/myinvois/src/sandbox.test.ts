import { type BusinessProfile, type ConsolidatedDay, sen } from "@openkedai/core";
import { describe, expect, it } from "vitest";
import { MYINVOIS_APIS, MyInvoisClient } from "./client";
import { consolidatedInvoice } from "./consolidated";

/**
 * Against LHDN's MyInvois sandbox (preprod), with a taxpayer's sandbox keys from the
 * environment, never from the repository. Skipped without them.
 */
const env = {
  clientId: process.env.MYINVOIS_SANDBOX_CLIENT_ID,
  clientSecret: process.env.MYINVOIS_SANDBOX_CLIENT_SECRET,
  tin: process.env.MYINVOIS_SANDBOX_TIN,
  idType: process.env.MYINVOIS_SANDBOX_ID_TYPE || "BRN",
  idNumber: process.env.MYINVOIS_SANDBOX_BRN,
};

const day: ConsolidatedDay = {
  series: "SBX-T1",
  date: "2026-10-01",
  receipts: { first: "SBX-T1-0001", last: "SBX-T1-0153", count: 153 },
  taxes: [
    { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: sen(161000), tax: sen(9660) },
    { code: "NT", kind: "not_taxable", rateBasisPoints: 0, amount: sen(1500), tax: sen(0) },
  ],
  serviceCharge: sen(16100),
  rounding: sen(-3),
};

describe.skipIf(!env.clientId || !env.clientSecret || !env.tin || !env.idNumber)(
  "MyInvois sandbox",
  () => {
    it("accepts and validates a consolidated e-invoice", { timeout: 120_000 }, async () => {
      const profile: BusinessProfile = {
        legalName: "OpenKedai sandbox test",
        tin: env.tin ?? "",
        idType: env.idType,
        idNumber: env.idNumber ?? "",
        activityCode: "56302",
        activity: "Coffee shops",
        email: "",
        address: {
          lines: ["12 Jalan Bunga Raya"],
          city: "Kuala Lumpur",
          postcode: "50250",
          state: "14",
          country: "MYS",
        },
        taxTypes: {},
      };
      const client = new MyInvoisClient({
        baseUrl: MYINVOIS_APIS.sandbox,
        clientId: env.clientId ?? "",
        clientSecret: env.clientSecret ?? "",
      });
      // A new number each run: MyInvois flags a repeat of the same one within 2 hours.
      const codeNumber = `SBX-CON-${Date.now().toString(36).toUpperCase()}`;
      const json = JSON.stringify(
        consolidatedInvoice({
          id: codeNumber,
          issuedAt: new Date(),
          period: { from: "2026-10-01", to: "2026-10-31" },
          days: [day],
          supplier: { profile, phone: "03-1234 5678", sstNumber: null },
        }),
      );
      const submitted = await client.submit([{ codeNumber, json }]);
      expect(submitted.rejected).toEqual([]);
      const uuid = submitted.accepted[0]?.uuid ?? "";

      let status = await client.submission(submitted.submissionUid);
      for (let i = 0; i < 40 && status.overall === "in progress"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        status = await client.submission(submitted.submissionUid);
      }
      const problems = status.overall === "valid" ? [] : await client.problems(uuid);
      expect(problems).toEqual([]);
      expect(status.documents[0]).toMatchObject({ status: "Valid", longId: expect.any(String) });
    });
  },
);
