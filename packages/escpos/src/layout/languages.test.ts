import { type Receipt, sen } from "@openkedai/core";
import { bilingual, createTranslator } from "@openkedai/i18n";
import { expect, describe as group, it } from "vitest";
import { describe } from "../describe";
import { PROFILE_58MM, PROFILE_80MM } from "../profile";
import { displayWidth } from "../text";
import { kitchenTicketJob } from "./kitchen";
import { receiptJob } from "./receipt";

const currency = { symbol: "RM", minorUnits: 2 };

/** A small Chinese restaurant's receipt, with item names in Chinese and English. */
const receipt: Receipt = {
  outletName: "Restoran Hup Kee 合记",
  outletAddress: "8 Jalan Petaling, Kuala Lumpur",
  outletPhone: "",
  header: "",
  footer: "",
  receiptNumber: "K1-T1-0002",
  issuedAt: "2026-10-28T19:05:00+08:00",
  staffName: "Mei Ling",
  channel: "takeaway",
  lines: [
    {
      lineId: "l1",
      name: "Char Kuey Teow 炒粿条",
      quantity: 2,
      modifiers: ["加蛋"],
      amount: sen(2200),
      discount: sen(0),
    },
  ],
  subtotal: sen(2200),
  discountTotal: sen(0),
  serviceCharge: { rateBasisPoints: 0, amount: sen(0) },
  taxes: [],
  pricesIncludeTax: false,
  total: sen(2200),
  rounding: sen(0),
  totalPaid: sen(2200),
  tenders: [{ paymentId: "p1", method: "cash", amount: sen(2200), tendered: sen(5000) }],
  change: sen(2800),
  eInvoiceQr: null,
};

group("receipts in other languages (ADR 0021)", () => {
  it("print Chinese with the printer's own font", () => {
    const t = createTranslator("zh-Hans");
    const text = describe(
      receiptJob(receipt, { profile: { ...PROFILE_80MM, chinese: "native" }, t, currency }),
    );
    expect(text).toContain(`[FS &]${t("cart.total")}`);
    expect(text).toContain("炒粿条");
    expect(text).toContain(t("receipt.thanks"));
    expect(text).toMatchSnapshot();
  });

  it("print labels in two languages", () => {
    const t = bilingual(createTranslator("en"), createTranslator("ms"));
    const text = describe(receiptJob(receipt, { profile: PROFILE_80MM, t, currency }));
    expect(text).toContain(`Subtotal / ${createTranslator("ms")("cart.subtotal")}`);
    expect(text).toContain("Receipt / Resit K1-T1-0002");
    expect(text).toContain("Served by / Dilayan oleh Mei Ling");
    expect(text).toMatchSnapshot();
  });

  it("fit labels in two languages on a 58 mm receipt", () => {
    const busy: Receipt = {
      ...receipt,
      taxRegistrationNumber: "W10-1808-32000001",
      channel: "dine_in",
      tableNumber: "12",
      serviceCharge: { rateBasisPoints: 1000, amount: sen(220) },
    };
    for (const [one, two] of [
      ["en", "ms"],
      ["ms", "zh-Hans"],
      ["zh-Hans", "en"],
    ] as const) {
      const t = bilingual(createTranslator(one), createTranslator(two));
      const profile = { ...PROFILE_58MM, chinese: "native" as const };
      const lines = describe(receiptJob(busy, { profile, t, currency }))
        .replace(/\[[^\]]*\]/g, "")
        .split("\n");
      for (const line of lines) expect(displayWidth(line), line).toBeLessThanOrEqual(32);
      expect(lines.join("\n")).toContain(
        t("receipt.sst", { number: "W10-1808-32000001" }).slice(0, 8),
      );
    }
  });

  it("draw Chinese lines as images on printers without a Chinese font", () => {
    const t = createTranslator("zh-Hans");
    const text = describe(receiptJob(receipt, { profile: PROFILE_80MM, t, currency }));
    expect(text).not.toContain("?");
    expect(text).toContain("[IMAGE 576x48]"); // the shop name, double size
    expect(text).toContain("[IMAGE 576x24]");
    expect(text).toContain("8 Jalan Petaling"); // lines without Chinese stay text
  });

  it("print kitchen tickets in the kitchen's language", () => {
    const t = createTranslator("ms");
    const ticket = {
      reference: "AB12",
      channel: "dine_in" as const,
      tableNumber: "4",
      time: "2026-10-28T19:05:00+08:00",
      staffName: "Mei Ling",
      reprint: false,
      items: [{ quantity: 1, name: "Nasi Lemak", modifiers: [] }],
    };
    const text = describe(kitchenTicketJob(ticket, { profile: PROFILE_80MM, t }));
    expect(text).toContain(t("receipt.table", { number: "4" }));
  });
});
