import { type Receipt, sen } from "@openkedai/core";
import { createTranslator } from "@openkedai/i18n";
import { expect, describe as group, it } from "vitest";
import { EscPos } from "../builder";
import { describe } from "../describe";
import { PROFILE_58MM, PROFILE_80MM } from "../profile";
import { printBarcode } from "./codes";
import { receiptJob } from "./receipt";

const t = createTranslator("en");
const currency = { symbol: "RM", minorUnits: 2 };

/** A retail sale, paid in cash: `KL1-T2-0042/2` on 2 December 2026. */
const sale: Receipt = {
  outletName: "Kedai Runcit Aminah",
  outletAddress: "12 Jalan Bunga Raya, 50250 Kuala Lumpur",
  outletPhone: "",
  header: "",
  footer: "",
  receiptNumber: "KL1-T2-0042/2",
  receiptCode: "R100226120200042020",
  issuedAt: "2026-12-02T14:03:11.000+08:00",
  staffName: "Aminah",
  channel: "retail",
  lines: [
    {
      lineId: "l1",
      name: "Milo 1kg",
      quantity: 1,
      modifiers: [],
      amount: sen(2690),
      discount: sen(0),
    },
  ],
  subtotal: sen(2690),
  discountTotal: sen(0),
  serviceCharge: { rateBasisPoints: 0, amount: sen(0) },
  taxes: [{ code: "SR5", rateBasisPoints: 500, taxableAmount: sen(2562), tax: sen(128) }],
  pricesIncludeTax: true,
  total: sen(2690),
  rounding: sen(0),
  totalPaid: sen(2690),
  tenders: [{ paymentId: "p1", method: "cash", amount: sen(2690), tendered: sen(3000) }],
  change: sen(310),
  eInvoiceQr: null,
};

const text = (bytes: Uint8Array) => describe(bytes);

group("the receipt code on a receipt", () => {
  it("prints the code as an image on 58 mm, after the tax summary, the number under it", async () => {
    const out = text(receiptJob(sale, { profile: PROFILE_58MM, t, currency }));
    await expect(out).toMatchFileSnapshot("./__snapshots__/receipt-code-58mm.txt");
    expect(out).toMatch(
      /SST summary[\s\S]*-{32}\n\[ALIGN center\]\[IMAGE 384x64\]KL1-T2-0042\/2\n/,
    );
    for (const line of out.replace(/\[[^\]]*\]/g, "").split("\n")) {
      expect(line.length).toBeLessThanOrEqual(32);
    }
  });

  it("prints it with the printer's own command on 80 mm when the profile says native", async () => {
    const profile = { ...PROFILE_80MM, barcode: "native" as const };
    const out = text(receiptJob(sale, { profile, t, currency }));
    await expect(out).toMatchFileSnapshot("./__snapshots__/receipt-code-80mm-native.txt");
    expect(out).toContain(
      "[BARCODE SETUP w=3 h=64 hri=0][BARCODE CODE128 R100226120200042020]KL1-T2-0042/2\n",
    );
  });

  it("prints no code, and no extra line, without one or on a bill", () => {
    const { receiptCode: _, ...plain } = sale;
    const without = text(receiptJob(plain, { profile: PROFILE_58MM, t, currency }));
    expect(without).not.toContain("[IMAGE");
    expect(without).not.toContain("KL1-T2-0042/2\n[");
    const bill = text(
      receiptJob(
        { ...plain, bill: { balance: sen(2690) } },
        { profile: PROFILE_58MM, t, currency },
      ),
    );
    expect(bill).not.toContain("BARCODE");
  });

  it("skips a code too wide for the paper, printing the number only once", () => {
    const narrow = { ...PROFILE_58MM, dots: 300 };
    const out = text(receiptJob(sale, { profile: narrow, t, currency }));
    expect(out).not.toContain("[IMAGE");
    expect(out.split("KL1-T2-0042/2").length).toBe(2);
  });
});

group("printBarcode", () => {
  it("returns false and prints nothing for a code Code 128 can't carry", () => {
    const p = new EscPos();
    expect(printBarcode(p, "x".repeat(60), PROFILE_80MM, 64)).toBe(false);
    expect(p.bytes()).toHaveLength(0);
  });
});
