import { describe, expect, it } from "vitest";
import { sen } from "../money";
import { addItem, ev, itemPayload, open } from "../order/events.testkit";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { buildReceipt, type ReceiptOutlet } from "./receipt";

const outlet: ReceiptOutlet = {
  name: "Kedai Kopi Aminah",
  address: "12 Jalan Bunga, Kuala Lumpur",
  phone: "03-1234 5678",
  receiptHeader: "",
  receiptFooter: "Terima kasih!",
  taxRegistrationNumber: "W10-1808-32000123",
};
const staff = new Map([["staff-1", "Aminah"]]);

function v1Paid(): Order {
  return replayOrder([
    open("e01", { tableNumber: "12" }),
    addItem("e02", "l1", 1290),
    ev("e03", "order.item_added", {
      lineId: "l2",
      productId: "teh",
      name: "Teh Tarik",
      unitPrice: sen(320),
      quantity: 1,
      modifiers: [{ modifierId: "m1", name: "Kurang manis", price: sen(0) }],
      tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
      serviceCharge: true,
      note: "hot",
    }),
    addItem("e04", "l3", 999),
    ev("e05", "order.item_voided", { lineId: "l3", reason: "Wrong item" }),
    ev("e06", "order.payment_recorded", {
      paymentId: "p1",
      method: "card",
      amount: sen(1000),
      rounding: sen(0),
      reference: "AUTH 123",
    }),
    ev("e07", "order.payment_recorded", {
      paymentId: "p2",
      method: "cash",
      amount: sen(870),
      rounding: sen(2),
      tendered: sen(1000),
      change: sen(130),
    }),
    ev(
      "e08",
      "order.closed",
      { receiptNumber: "K1-T1-0001" },
      { occurredAt: "2026-10-27T12:30:00+08:00" },
    ),
  ]) as Order;
}

describe("buildReceipt", () => {
  it("collects everything a V1 receipt shows", () => {
    const receipt = buildReceipt(v1Paid(), outlet, staff);
    expect(receipt).toMatchObject({
      outletName: "Kedai Kopi Aminah",
      taxRegistrationNumber: "W10-1808-32000123",
      receiptNumber: "K1-T1-0001",
      issuedAt: "2026-10-27T12:30:00+08:00",
      staffName: "Aminah",
      channel: "dine_in",
      tableNumber: "12",
      subtotal: 1610,
      discountTotal: 0,
      serviceCharge: { rateBasisPoints: 1000, amount: 161 },
      taxes: [{ code: "SR6", rateBasisPoints: 600, taxableAmount: 1610, tax: 97 }],
      pricesIncludeTax: false,
      total: 1868,
      rounding: 2,
      totalPaid: 1870,
      change: 130,
      eInvoiceQr: null,
    });
    expect(receipt.lines).toEqual([
      { lineId: "l1", name: "Item l1", quantity: 1, modifiers: [], amount: 1290, discount: 0 },
      {
        lineId: "l2",
        name: "Teh Tarik",
        quantity: 1,
        modifiers: ["Kurang manis"],
        note: "hot",
        amount: 320,
        discount: 0,
      },
    ]);
    expect(receipt.tenders).toEqual([
      { paymentId: "p1", method: "card", amount: 1000, reference: "AUTH 123" },
      { paymentId: "p2", method: "cash", amount: 870, tendered: 1000 },
    ]);
  });

  it("passes a retail order's channel through, with an entered price as any other", () => {
    const order = replayOrder([
      open("e01", { channel: "retail", serviceChargeBasisPoints: 0, pricing: "inclusive" }),
      ev("e02", "order.item_added", { ...itemPayload("l1", 1290, "NT"), priceEntered: true }),
      ev("e03", "order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: sen(1290),
        rounding: sen(0),
      }),
      ev("e04", "order.closed", { receiptNumber: "KL1-T1-0043" }),
    ]) as Order;
    const receipt = buildReceipt(order, outlet, staff);
    expect(receipt.channel).toBe("retail");
    expect(receipt.tableNumber).toBeUndefined();
    expect(receipt.total).toBe(1290);
    expect(receipt.serviceCharge.amount).toBe(0);
  });

  it("names plugin tenders and shows order fields and receipt blocks (ADR 0018)", () => {
    const order = replayOrder([
      open("e01", { channel: "takeaway" }),
      addItem("e02", "l1", 1290),
      ev("e03", "order.fields_set", {
        fields: [
          {
            fieldId: "d:plate",
            label: "Car plate",
            value: "WXY 1234",
            receipt: true,
            kitchen: true,
          },
          { fieldId: "d:pager", label: "Pager", value: "7", receipt: false, kitchen: true },
        ],
      }),
      ev("e04", "order.payment_recorded", {
        paymentId: "p1",
        method: "ewallet",
        amount: sen(1496),
        rounding: sen(0),
        tender: { id: "grab:grabpay", name: "GrabPay" },
      }),
      ev("e05", "order.closed", { receiptNumber: "KL1-T1-0042" }),
    ]) as Order;
    const receipt = buildReceipt(order, outlet, staff, {
      receiptBlocks: [
        {
          id: "s:survey",
          text: { en: "Rate us", ms: "Nilai kami" },
          qr: "https://x.my/{receiptNumber}",
        },
        { id: "s:dine", text: "Dine-in only", channels: ["dine_in"] },
        { id: "s:total", text: "Paid {total} on {date}" },
      ],
      language: "ms",
      currency: { symbol: "RM", minorUnits: 2 },
    });
    expect(receipt.tenders).toEqual([
      { paymentId: "p1", method: "ewallet", name: "GrabPay", amount: 1496 },
    ]);
    expect(receipt.fields).toEqual([{ label: "Car plate", value: "WXY 1234" }]);
    expect(receipt.blocks).toEqual([
      { id: "s:survey", text: "Nilai kami", qr: "https://x.my/KL1-T1-0042" },
      { id: "s:total", text: "Paid RM14.96 on 2026-10-27" },
    ]);
  });

  it("shows a card payment's approval code, brand and last 4 digits, not the provider's ids (M12)", () => {
    const order = replayOrder([
      open("e01"),
      addItem("e02", "l1", 1000),
      ev("e03", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(1100),
        rounding: sen(0),
        tender: { id: "stripe:reader", name: "Card reader" },
        authCode: "A1B2C3",
        cardBrand: "visa",
        last4: "4242",
        provider: { id: "stripe", ref: "pi_123", terminalId: "tmr_456" },
      }),
    ]) as Order;
    expect(buildReceipt(order, outlet, staff).tenders).toEqual([
      {
        paymentId: "p1",
        method: "card",
        name: "Card reader",
        amount: 1100,
        authCode: "A1B2C3",
        cardBrand: "visa",
        last4: "4242",
      },
    ]);
  });

  it("leaves out what an open, unregistered order does not have", () => {
    const order = replayOrder([open("e01"), addItem("e02", "l1", 500)]) as Order;
    const receipt = buildReceipt(order, { ...outlet, taxRegistrationNumber: null }, new Map());
    expect(receipt).not.toHaveProperty("taxRegistrationNumber");
    expect(receipt).not.toHaveProperty("receiptNumber");
    expect(receipt).not.toHaveProperty("tableNumber");
    expect(receipt.issuedAt).toBe("2026-10-27T12:00:00+08:00");
    expect(receipt.staffName).toBe("");
    expect(receipt).toMatchObject({ rounding: 0, change: 0, tenders: [] });
    expect(receipt).not.toHaveProperty("fields");
    expect(receipt).not.toHaveProperty("blocks");
    const noBlocks = buildReceipt(order, outlet, staff, {
      receiptBlocks: [{ id: "a", text: "Delivery", channels: ["delivery"] }],
      language: "en",
      currency: { symbol: "RM", minorUnits: 2 },
    });
    expect(noBlocks).not.toHaveProperty("blocks");
  });
});

describe("buildReceipt for split bills and printed bills (ADR 0025)", () => {
  const split = (...more: Parameters<typeof replayOrder>[0]) =>
    replayOrder([
      open("e01", { tableNumber: "5" }),
      addItem("e02", "l1", 1290),
      ev("e03", "order.item_added", {
        ...itemPayload("l2", 1200),
        name: "Satay platter",
      }),
      ev("e04", "order.split_set", {
        split: {
          by: "items",
          parts: [
            {
              partId: "a",
              seat: 1,
              lines: [
                { lineId: "l1", units: 1, of: 1 },
                { lineId: "l2", units: 1, of: 2 },
              ],
            },
            { partId: "b", lines: [{ lineId: "l2", units: 1, of: 2 }] },
          ],
        },
      }),
      ...more,
    ]) as Order;

  it("prints a part's own items, amounts and payments, numbered after the order", () => {
    const order = split(
      ev("e05", "order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: sen(2195),
        rounding: sen(2),
        tendered: sen(2200),
        change: sen(5),
        partId: "a",
      }),
      ev(
        "e06",
        "order.part_closed",
        { partId: "a", receiptNumber: "K1-T1-0009" },
        { occurredAt: "2026-10-27T13:00:00+08:00" },
      ),
    );
    const receipt = buildReceipt(order, outlet, staff, undefined, { partId: "a" });
    expect(receipt).toMatchObject({
      receiptNumber: "K1-T1-0009/1",
      issuedAt: "2026-10-27T13:00:00+08:00",
      part: { number: 1, count: 2, by: "items", seat: 1, billTotal: 2888 },
      // Nasi lemak 12.90 + SST 0.78 + service 1.29, and half the satay platter: 6.00 + 0.36 + 0.60.
      total: 2193,
      rounding: 2,
      totalPaid: 2195,
      change: 5,
    });
    expect(
      receipt.lines.map(({ name, quantity, portion, amount }) => ({
        name,
        quantity,
        portion,
        amount,
      })),
    ).toEqual([
      { name: "Item l1", quantity: 1, portion: undefined, amount: 1290 },
      { name: "Satay platter", quantity: 1, portion: { units: 1, of: 2 }, amount: 600 },
    ]);
    expect(receipt.tenders.map((tender) => tender.paymentId)).toEqual(["p1"]);
    // The other part has no receipt number until it is paid.
    const other = buildReceipt(order, outlet, staff, undefined, { partId: "b" });
    expect(other.receiptNumber).toBeUndefined();
    expect(other.part).toEqual({ number: 2, count: 2, by: "items", billTotal: 2888 });
    expect(other.total).toBe(695);
    expect(() => buildReceipt(order, outlet, staff, undefined, { partId: "zz" })).toThrow(
      /no part zz/,
    );
  });

  it("prints the whole bill on an equal split's part, with the part's amounts", () => {
    const order = replayOrder([
      open("e01"),
      addItem("e02", "l1", 1290),
      addItem("e03", "l2", 320),
      ev("e04", "order.split_set", {
        split: { by: "equal", parts: [{ partId: "a" }, { partId: "b" }] },
      }),
    ]) as Order;
    const receipt = buildReceipt(order, outlet, staff, undefined, { partId: "b", bill: true });
    expect(receipt.lines.map((line) => line.amount)).toEqual([1290, 320]);
    expect(receipt).toMatchObject({
      part: { number: 2, count: 2, by: "equal", billTotal: 1868 },
      subtotal: 805,
      serviceCharge: { amount: 81 },
      total: 934,
      bill: { balance: 934 },
    });
    expect(receipt.receiptNumber).toBeUndefined();
  });

  it("prints a bill to check before paying, with what is still due", () => {
    const order = replayOrder([
      open("e01"),
      addItem("e02", "l1", 1290),
      ev("e03", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(1000),
        rounding: sen(0),
      }),
      ev("e04", "order.bill_printed", {}, { occurredAt: "2026-10-27T12:45:00+08:00" }),
    ]) as Order;
    const receipt = buildReceipt(order, outlet, staff, undefined, { bill: true });
    expect(receipt).toMatchObject({
      bill: { balance: 496 },
      issuedAt: "2026-10-27T12:45:00+08:00",
      total: 1496,
    });
    expect(receipt.receiptNumber).toBeUndefined();
    expect(receipt.part).toBeUndefined();
    const before = replayOrder([open("e01"), addItem("e02", "l1", 1290)]) as Order;
    expect(buildReceipt(before, outlet, staff, undefined, { bill: true }).issuedAt).toBe(
      "2026-10-27T12:00:00+08:00",
    );
  });

  it("adds the receipt code when asked (ADR 0042): from the number and the close's local date", () => {
    expect(buildReceipt(v1Paid(), outlet, staff).receiptCode).toBeUndefined();
    const receipt = buildReceipt(v1Paid(), outlet, staff, undefined, { code: true });
    expect(receipt.receiptCode).toMatch(/^R1001261027000010{2}\d$/);
    const order = split(
      ev("e05", "order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: sen(2195),
        rounding: sen(2),
        partId: "a",
      }),
      ev(
        "e06",
        "order.part_closed",
        { partId: "a", receiptNumber: "K1-T1-0009" },
        { occurredAt: "2026-10-27T13:00:00+08:00" },
      ),
    );
    const part = buildReceipt(order, outlet, staff, undefined, { partId: "a", code: true });
    expect(part.receiptCode).toMatch(/^R1001261027000090{1}1\d$/);
    // A bill has no number, so no code; nor has a number the code can't hold.
    expect(
      buildReceipt(order, outlet, staff, undefined, { bill: true, code: true }).receiptCode,
    ).toBeUndefined();
    const t0 = replayOrder([
      open("e01"),
      addItem("e02", "l1", 1290),
      ev("e03", "order.closed", { receiptNumber: "K1-P1-0001" }),
    ]) as Order;
    expect(buildReceipt(t0, outlet, staff, undefined, { code: true }).receiptCode).toBeUndefined();
  });
});
