import { type ShiftReport, sen } from "@openkedai/core";
import { createTranslator } from "@openkedai/i18n";
import { expect, describe as group, it } from "vitest";
import { describe } from "../describe";
import { PROFILE_58MM, PROFILE_80MM } from "../profile";
import { shiftReportJob, shiftReportRows } from "./shift-report";

const t = createTranslator("en");
const currency = { symbol: "RM", minorUnits: 2 };
const context = {
  t,
  currency,
  outletName: "Kedai Kopi Aminah",
  deviceName: "Counter (T1)",
  staffNames: new Map([["staff-1", "Aminah"]]),
};

/** The seeded shift from core's report test: three orders, cash in and out, RM0.20 short. */
const z: ShiftReport = {
  kind: "Z",
  shiftId: "s1",
  number: 12,
  deviceId: "dev-1",
  opened: { at: "2026-10-27T08:00:00+08:00", by: "staff-1" },
  closed: { at: "2026-10-27T22:05:00+08:00", by: "staff-1" },
  sales: {
    orders: 3,
    itemsTotal: sen(4860),
    discountTotal: sen(425),
    subtotal: sen(4435),
    serviceCharge: sen(331),
    taxes: [
      {
        code: "SR6",
        kind: "standard",
        rateBasisPoints: 600,
        taxableAmount: sen(4210),
        tax: sen(253),
      },
      {
        code: "SR8",
        kind: "standard",
        rateBasisPoints: 800,
        taxableAmount: sen(225),
        tax: sen(18),
      },
    ],
    taxTotal: sen(271),
    total: sen(5037),
  },
  rounding: sen(2),
  tenders: [
    { method: "cash", count: 2, amount: sen(2870) },
    { method: "card", count: 1, amount: sen(1197) },
    { method: "qr", count: 1, amount: sen(972) },
  ],
  collected: sen(5039),
  refunds: [],
  refunded: sen(0),
  voids: { count: 1, amount: sen(450) },
  discounts: { count: 2, amount: sen(425) },
  openOrders: 0,
  cash: {
    openingFloat: sen(20000),
    sales: sen(2870),
    refunds: sen(0),
    paidIn: sen(5000),
    paidOut: sen(1250),
    expected: sen(26620),
    counted: sen(26600),
    variance: sen(-20),
  },
};

group("shift report layout", () => {
  it("prints the Z-report on 80 mm paper (snapshot)", async () => {
    const text = describe(shiftReportJob(z, { ...context, profile: PROFILE_80MM }));
    await expect(text).toMatchFileSnapshot("./__snapshots__/z-report-80mm.txt");
    expect(text).toContain("Over (+) / short (-)");
    expect(text).toContain("Counted by: ");
  });

  it("fits 58 mm paper", () => {
    const text = describe(shiftReportJob(z, { ...context, profile: PROFILE_58MM }));
    for (const line of text.replace(/\[[^\]]*\]/g, "").split("\n"))
      expect(line.length).toBeLessThanOrEqual(32);
  });

  it("shows an X-report's time, open orders and refunds, without a count", () => {
    const { closed: _, ...open } = z;
    const { counted: __, variance: ___, ...cash } = z.cash;
    const x: ShiftReport = {
      ...open,
      kind: "X",
      openOrders: 2,
      refunds: [{ method: "cash", count: 1, amount: sen(300) }],
      refunded: sen(300),
      cash: { ...cash, refunds: sen(300), expected: sen(26320) },
    };
    const rows = shiftReportRows(x, { ...context, printedAt: "2026-10-27T15:00:00+08:00" });
    expect(rows[0]).toEqual({ kind: "title", text: "X-REPORT" });
    const pairs = rows.flatMap((row) => (row.kind === "row" ? [[row.left, row.right]] : []));
    expect(pairs).toContainEqual(["Printed", "27/10/2026 15:00"]);
    expect(pairs).toContainEqual(["Open orders", "2"]);
    expect(pairs).toContainEqual(["Cash (1)", "-3.00"]);
    expect(pairs).toContainEqual(["Total refunded", "-3.00"]);
    expect(pairs).toContainEqual(["Cash refunds", "-3.00"]);
    expect(pairs.some(([left]) => left === "Counted cash")).toBe(false);

    const text = describe(shiftReportJob(x, { ...context, profile: PROFILE_80MM }));
    expect(text).not.toContain("Counted by");
    // Without a time, an X-report leaves the line out; zero amounts are never negative.
    const quiet = shiftReportRows(
      { ...x, openOrders: 0, cash: { ...x.cash, paidOut: sen(0) } },
      { ...context, staffNames: new Map() },
    );
    const quietPairs = quiet.flatMap((row) => (row.kind === "row" ? [[row.left, row.right]] : []));
    expect(quietPairs.some(([left]) => left === "Printed" || left === "Open orders")).toBe(false);
    expect(quietPairs).toContainEqual(["Opened", "27/10/2026 08:00"]);
    expect(quietPairs).toContainEqual(["Cash out", "0.00"]);

    // Blind close hides the expected cash until the Z-report.
    const blind = (report: ShiftReport) =>
      shiftReportRows(report, { ...context, hideExpected: true }).some(
        (row) => row.kind === "row" && row.left === "Expected cash",
      );
    expect(blind(x)).toBe(false);
    expect(blind(z)).toBe(true);
  });
});
