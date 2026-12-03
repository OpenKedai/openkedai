import { type BusinessProfile, type ConsolidatedDay, sen } from "@openkedai/core";
import { describe, expect, it } from "vitest";
import { MyInvoisBusyError, MyInvoisClient } from "./client";
import { consolidatedInvoice } from "./consolidated";
import { myInvoisEmulator } from "./emulator";
import { MyInvoisError } from "./http";

const NOW = Date.parse("2026-11-03T01:30:00Z");

const profile: BusinessProfile = {
  legalName: "Kedai Kopi Aminah Sdn. Bhd.",
  tin: "C12345678900",
  idType: "BRN",
  idNumber: "202001234567",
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

const day: ConsolidatedDay = {
  series: "KL1-T1",
  date: "2026-10-01",
  receipts: { first: "KL1-T1-0001", last: "KL1-T1-0002", count: 2 },
  taxes: [
    { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: sen(1610), tax: sen(97) },
    { code: "ZR", kind: "zero", rateBasisPoints: 0, amount: sen(500), tax: sen(0) },
  ],
  serviceCharge: sen(161),
  rounding: sen(2),
};

function document(id = "KL1-CON-202610-1", changes: Partial<BusinessProfile> = {}) {
  const json = JSON.stringify(
    consolidatedInvoice({
      id,
      issuedAt: new Date(NOW),
      period: { from: "2026-10-01", to: "2026-10-31" },
      days: [day],
      supplier: { profile: { ...profile, ...changes }, phone: "03-1234 5678", sstNumber: null },
    }),
  );
  return { codeNumber: id, json };
}

function setUp() {
  const emulator = myInvoisEmulator({ now: () => NOW });
  const client = new MyInvoisClient({
    baseUrl: "http://myinvois",
    clientId: emulator.clientId,
    clientSecret: emulator.clientSecret,
    fetch: emulator.fetch,
    now: () => NOW,
  });
  return { emulator, client };
}

describe("MyInvoisClient against the emulator", () => {
  it("submits a consolidated e-invoice and follows it to valid, signing in once", async () => {
    const { emulator, client } = setUp();
    const result = await client.submit([document()]);
    expect(result.rejected).toEqual([]);
    expect(result.accepted).toEqual([{ uuid: expect.any(String), codeNumber: "KL1-CON-202610-1" }]);
    expect((await client.submission(result.submissionUid)).overall).toBe("in progress");
    const done = await client.submission(result.submissionUid);
    expect(done.overall).toBe("valid");
    expect(done.documents).toEqual([
      {
        uuid: result.accepted[0]?.uuid,
        codeNumber: "KL1-CON-202610-1",
        status: "Valid",
        longId: expect.any(String),
      },
    ]);
    expect(emulator.logins()).toBe(1);
  });

  it("reports a document MyInvois rejects, or finds invalid, with its reasons", async () => {
    const { emulator, client } = setUp();
    const wrongTin = await client.submit([document("A-1", { tin: "C99999999990" })]);
    expect(wrongTin.rejected).toEqual([
      { codeNumber: "A-1", message: "The supplier's TIN isn't the taxpayer's who signed in" },
    ]);

    const bad = document("A-2", { address: { ...profile.address, state: "17" } });
    const submitted = await client.submit([bad]);
    await client.submission(submitted.submissionUid);
    expect((await client.submission(submitted.submissionUid)).documents[0]?.status).toBe("Invalid");
    const uuid = submitted.accepted[0]?.uuid ?? "";
    expect(await client.problems(uuid)).toEqual(["The supplier's state code isn't valid"]);
    expect(emulator.documents()).toHaveLength(1);
  });

  it("signs in again when the token is refused, and says why a sign-in fails", async () => {
    const { client } = setUp();
    await client.submit([document("B-1")]);
    // The emulator forgets tokens it never gave; a stale one gets a 401 and one retry.
    (client as unknown as { token: { value: string; until: number } }).token = {
      value: "stale",
      until: NOW + 60_000,
    };
    await expect(client.submit([document("B-2")])).resolves.toMatchObject({ rejected: [] });

    const emulator = myInvoisEmulator({ now: () => NOW });
    const wrong = new MyInvoisClient({
      baseUrl: "http://myinvois",
      clientId: "nope",
      clientSecret: "nope",
      fetch: emulator.fetch,
    });
    await expect(wrong.submit([document()])).rejects.toThrow("invalid_client");
  });

  it("passes on MyInvois being busy, a duplicate and an outage", async () => {
    const { emulator, client } = setUp();
    await client.submission("none").catch(() => undefined); // signs in
    emulator.busyNext(42);
    const busy = await client.submit([document()]).catch((error: unknown) => error);
    expect(busy).toBeInstanceOf(MyInvoisBusyError);
    expect((busy as MyInvoisBusyError).retryAfter).toBe(42);

    await client.submit([document("C-1")]);
    const again = await client.submit([document("C-1")]).catch((error: unknown) => error);
    expect(again).toBeInstanceOf(MyInvoisError);
    expect(again).toMatchObject({ status: 422, message: "Duplicated submission" });

    emulator.failNext();
    await expect(client.submission("x")).rejects.toMatchObject({ status: 503 });
  });

  it("reads MyInvois's first answers about a submission as still in progress", async () => {
    // What the sandbox answered right after a submission: 404 for about a second, then
    // `InProgress`, then `Valid` before the documents are listed, then the document.
    const answers = [
      { status: 404, json: { error: { message: "Not found" } } },
      {
        status: 200,
        json: {
          overallStatus: "InProgress",
          documentCount: 1,
          documentSummary: [{ uuid: "U1", internalId: "A-1", status: "Submitted", longId: "" }],
        },
      },
      { status: 200, json: { overallStatus: "Valid", documentCount: 1, documentSummary: [] } },
      {
        status: 200,
        json: {
          overallStatus: "PartiallyValid",
          documentCount: 2,
          documentSummary: [
            { uuid: "U1", internalId: "A-1", status: "Valid", longId: "L1" },
            { uuid: "U2", internalId: "A-2", status: "Invalid", longId: "" },
          ],
        },
      },
    ];
    const client = new MyInvoisClient({
      baseUrl: "http://myinvois",
      clientId: "id",
      clientSecret: "secret",
      fetch: async (url) => {
        const answer = url.endsWith("/connect/token")
          ? { status: 200, json: { access_token: "t", expires_in: 3600 } }
          : (answers.shift() ?? { status: 500, json: {} });
        return {
          ok: answer.status < 300,
          status: answer.status,
          headers: new Headers(),
          text: async () => JSON.stringify(answer.json),
        };
      },
    });
    const states = [];
    for (let i = 0; i < 4; i++) states.push(await client.submission("S1"));
    expect(states.map((state) => state.overall)).toEqual([
      "in progress",
      "in progress",
      "in progress",
      "partially valid",
    ]);
    expect(states[1]?.documents).toEqual([{ uuid: "U1", codeNumber: "A-1", status: "Submitted" }]);
    expect(states[3]?.documents).toEqual([
      { uuid: "U1", codeNumber: "A-1", status: "Valid", longId: "L1" },
      { uuid: "U2", codeNumber: "A-2", status: "Invalid" },
    ]);
  });
});
