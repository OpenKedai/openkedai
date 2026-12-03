import { describe, expect, it } from "vitest";
import {
  checkFieldValue,
  checkTenderDetails,
  extrasForChannel,
  fillPlaceholders,
  localize,
  resolveReceiptBlocks,
} from "./extras";
import { NO_EXTRAS, type OrderField, type PosExtras, type Tender } from "./types";

const values = {
  receiptNumber: "KL1-T1-0042",
  outletName: "Kedai Kopi",
  total: "RM12.90",
  totalSen: "1290",
  date: "2026-10-27",
};

const field = (overrides: Partial<OrderField> = {}): OrderField => ({
  id: "f",
  label: "Plate",
  type: "text",
  required: false,
  maxLength: 10,
  print: { receipt: true, kitchen: false },
  ...overrides,
});

describe("localize", () => {
  it("picks the language and falls back to English", () => {
    const text = { en: "Thank you", ms: "Terima kasih" };
    expect(localize(text, "ms")).toBe("Terima kasih");
    expect(localize(text, "zh-Hans")).toBe("Thank you");
    expect(localize("Same everywhere", "ms")).toBe("Same everywhere");
  });
});

describe("extrasForChannel", () => {
  it("keeps blocks and fields for the order's channel", () => {
    const extras: PosExtras = {
      tenders: [
        { id: "g:grabpay", name: "GrabPay", method: "ewallet", reference: "none", last4: "none" },
      ],
      receiptBlocks: [
        { id: "all", text: "Hi" },
        { id: "dine", text: "Dine", channels: ["dine_in"] },
      ],
      orderFields: [field({ id: "plate", channels: ["takeaway"] }), field({ id: "any" })],
    };
    const takeaway = extrasForChannel(extras, "takeaway");
    expect(takeaway.tenders).toHaveLength(1);
    expect(takeaway.receiptBlocks.map((b) => b.id)).toEqual(["all"]);
    expect(takeaway.orderFields.map((f) => f.id)).toEqual(["plate", "any"]);
    expect(extrasForChannel(extras, "dine_in").orderFields.map((f) => f.id)).toEqual(["any"]);
    expect(extrasForChannel(NO_EXTRAS, "delivery")).toEqual(NO_EXTRAS);
  });
});

describe("receipt blocks", () => {
  it("fill known placeholders and leave others", () => {
    expect(fillPlaceholders("{outletName} {receiptNumber} {total} {totalSen} {date}", values)).toBe(
      "Kedai Kopi KL1-T1-0042 RM12.90 1290 2026-10-27",
    );
    expect(fillPlaceholders("{nope} {toString} {}", values)).toBe("{nope} {toString} {}");
  });

  it("resolve text in the receipt's language and the QR contents", () => {
    const blocks = [
      {
        id: "survey",
        text: { en: "Rate us", ms: "Nilai kami" },
        qr: "https://x.my/r/{receiptNumber}",
      },
      { id: "plain", text: "Total {total}" },
      { id: "qr-only", qr: "{totalSen}" },
    ];
    expect(resolveReceiptBlocks(blocks, "ms", values)).toEqual([
      { id: "survey", text: "Nilai kami", qr: "https://x.my/r/KL1-T1-0042" },
      { id: "plain", text: "Total RM12.90" },
      { id: "qr-only", qr: "1290" },
    ]);
  });
});

describe("checkFieldValue", () => {
  it("trims and allows an empty optional field", () => {
    expect(checkFieldValue(field(), "  WXY 1234 ")).toEqual({ value: "WXY 1234" });
    expect(checkFieldValue(field(), "   ")).toEqual({ value: "" });
  });

  it("reports a missing, too long or malformed value", () => {
    expect(checkFieldValue(field({ required: true }), " ")).toEqual({ problem: "required" });
    expect(checkFieldValue(field({ maxLength: 3 }), "ABCD")).toEqual({ problem: "tooLong" });
    expect(checkFieldValue(field({ type: "number" }), "12a")).toEqual({ problem: "invalid" });
    expect(checkFieldValue(field({ type: "number" }), "042")).toEqual({ value: "042" });
    expect(checkFieldValue(field({ type: "phone", maxLength: 20 }), "+60 12-345 6789")).toEqual({
      value: "+60 12-345 6789",
    });
    expect(checkFieldValue(field({ type: "phone" }), "call me")).toEqual({ problem: "invalid" });
  });
});

describe("checkTenderDetails", () => {
  const tender = (overrides: Partial<Tender> = {}): Tender => ({
    id: "maybank",
    name: "Maybank card",
    method: "card",
    reference: "none",
    last4: "none",
    ...overrides,
  });

  it("keeps only what the payment type asks for, trimmed", () => {
    expect(checkTenderDetails(tender(), { reference: " 123 ", last4: "4242" })).toEqual({});
    expect(
      checkTenderDetails(tender({ reference: "optional", last4: "optional" }), {
        reference: " A12345 ",
        last4: " 4242 ",
      }),
    ).toEqual({ reference: "A12345", last4: "4242" });
    expect(
      checkTenderDetails(tender({ reference: "optional", last4: "optional" }), {
        reference: " ",
        last4: "",
      }),
    ).toEqual({});
    expect(checkTenderDetails(tender({ reference: "optional", last4: "optional" }), {})).toEqual(
      {},
    );
  });

  it("asks for a required approval code or last 4 digits, and checks the digits", () => {
    const strict = tender({ reference: "required", last4: "required" });
    expect(checkTenderDetails(strict, { reference: "", last4: "4242" })).toEqual({
      problem: "referenceRequired",
    });
    expect(checkTenderDetails(strict, { reference: "A1", last4: " " })).toEqual({
      problem: "last4Required",
    });
    expect(checkTenderDetails(strict, { reference: "A1", last4: "424" })).toEqual({
      problem: "last4Invalid",
    });
    expect(checkTenderDetails(strict, { reference: "A1", last4: "42a2" })).toEqual({
      problem: "last4Invalid",
    });
    expect(
      checkTenderDetails(tender({ reference: "optional" }), { reference: "x".repeat(41) }),
    ).toEqual({ problem: "referenceTooLong" });
  });
});
