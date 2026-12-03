/** Lines sold by weight or length on receipts and kitchen tickets (ADR 0039). */
import { type Receipt, sen } from "@openkedai/core";
import { createTranslator, type Locale } from "@openkedai/i18n";
import { expect, describe as group, it } from "vitest";
import { describe } from "../describe";
import { PROFILE_58MM, PROFILE_80MM } from "../profile";
import { displayWidth } from "../text";
import { type KitchenTicket, kitchenTicketJob } from "./kitchen";
import { receiptJob } from "./receipt";

const currency = { symbol: "RM", minorUnits: 2 };

/** W1 at a shop: prawns and chicken by weight (one name long enough to wrap), bread by the piece. */
const w1: Receipt = {
  outletName: "Pasar Mini Aminah",
  outletAddress: "12 Jalan Bunga Raya, Kuala Lumpur",
  outletPhone: "",
  header: "",
  footer: "",
  receiptNumber: "K1-T1-0003",
  issuedAt: "2026-12-02T10:15:00+08:00",
  staffName: "Aminah",
  channel: "retail",
  lines: [
    {
      lineId: "l1",
      name: "Udang harimau segar (Tiger prawns) 虾",
      quantity: 346,
      unit: "kg",
      unitPrice: sen(1290),
      modifiers: [],
      amount: sen(446),
      discount: sen(0),
    },
    {
      lineId: "l2",
      name: "Ayam",
      quantity: 250,
      unit: "kg",
      unitPrice: sen(998),
      modifiers: [],
      amount: sen(250),
      discount: sen(0),
    },
    {
      lineId: "l3",
      name: "Roti",
      quantity: 2,
      modifiers: [],
      amount: sen(1300),
      discount: sen(0),
    },
  ],
  subtotal: sen(1996),
  discountTotal: sen(0),
  serviceCharge: { rateBasisPoints: 0, amount: sen(0) },
  taxes: [{ code: "NT", rateBasisPoints: 0, taxableAmount: sen(1996), tax: sen(0) }],
  pricesIncludeTax: true,
  total: sen(1996),
  rounding: sen(-1),
  totalPaid: sen(1995),
  tenders: [{ paymentId: "p1", method: "cash", amount: sen(1995), tendered: sen(2000) }],
  change: sen(5),
  eInvoiceQr: null,
};

const LANGUAGES: Locale[] = ["en", "ms", "zh-Hans"];
const PROFILES = [
  ["32", PROFILE_58MM],
  ["48", PROFILE_80MM],
] as const;

/** The text lines of a job, without the markers for commands and images. */
const textLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/\[[^\]]*\]/g, ""))
    .filter((line) => line.trim() !== "");

group("a weighed line on a receipt", () => {
  for (const language of LANGUAGES) {
    for (const [columns, profile] of PROFILES) {
      it(`prints the measure under the name (${language}, ${columns} columns)`, async () => {
        const t = createTranslator(language);
        const text = describe(receiptJob(w1, { profile, t, currency }));
        await expect(text).toMatchFileSnapshot(
          `./__snapshots__/weighed-${language}-${columns}.txt`,
        );
        // The measure line is ASCII in every language: symbols are never translated.
        expect(text).toContain("  0.346 kg x RM12.90/kg");
        expect(text).toContain("  0.250 kg x RM9.98/kg");
        expect(text).toContain("2 x Roti");
        expect(text).not.toContain("346 x");
        for (const line of textLines(text)) {
          expect(displayWidth(line)).toBeLessThanOrEqual(profile.columns);
        }
      });
    }
  }

  it("wraps a measure line that could ever be longer than the paper", () => {
    const t = createTranslator("en");
    const big: Receipt = {
      ...w1,
      lines: [
        {
          ...(w1.lines[0] as Receipt["lines"][number]),
          quantity: 1_000_000,
          unitPrice: sen(123_456_789),
        },
      ],
    };
    const text = describe(receiptJob(big, { profile: PROFILE_58MM, t, currency }));
    for (const line of textLines(text)) expect(displayWidth(line)).toBeLessThanOrEqual(32);
    expect(text).toContain("1000.000 kg x");
  });

  it("prints a share of a shared weighed line with its portion", () => {
    const t = createTranslator("en");
    const shared: Receipt = {
      ...w1,
      lines: [
        {
          ...(w1.lines[1] as Receipt["lines"][number]),
          portion: { units: 1, of: 2 },
          amount: sen(125),
        },
      ],
    };
    const text = describe(receiptJob(shared, { profile: PROFILE_80MM, t, currency }));
    expect(text).toContain("Ayam (1/2)");
    expect(text).toContain("  0.250 kg x RM9.98/kg");
  });
});

group("a weighed item on a kitchen ticket", () => {
  const ticket: KitchenTicket = {
    reference: "AB12",
    channel: "dine_in",
    tableNumber: "4",
    time: "2026-12-02T19:05:00+08:00",
    staffName: "Mei Ling",
    reprint: false,
    items: [
      { quantity: 850, unit: "kg", name: "Ikan siakap stim limau", modifiers: ["Pedas"] },
      { quantity: 2, name: "Teh tarik", modifiers: [] },
    ],
  };

  for (const [columns, profile] of PROFILES) {
    it(`prints the weight before the name (${columns} columns)`, async () => {
      const t = createTranslator("ms");
      const text = describe(kitchenTicketJob(ticket, { profile, t }));
      await expect(text).toMatchFileSnapshot(`./__snapshots__/weighed-kitchen-${columns}.txt`);
      expect(text).toContain("0.850 kg Ikan siakap");
      expect(text).toContain("2 x Teh tarik");
      expect(text).not.toContain("850 x");
    });
  }
});
