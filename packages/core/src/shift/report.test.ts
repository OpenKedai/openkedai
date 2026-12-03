import { describe, expect, it } from "vitest";
import type { OrderEvent, PaymentMethod } from "../events";
import { type Money, sen, sum } from "../money";
import { orderBill } from "../order/bill";
import { addItem, ev, itemPayload, open } from "../order/events.testkit";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { cashIn, cashOut, closeShift, openShift } from "./events.testkit";
import { replayShift } from "./reducer";
import { shiftReport } from "./report";
import type { Shift } from "./types";

function order(orderId: string, events: OrderEvent[]): Order {
  const replayed = replayOrder(events.map((event) => ({ ...event, orderId })));
  if (!replayed) throw new Error("not opened");
  return replayed;
}

function shift(...extra: Parameters<typeof replayShift>[0]): Shift {
  const replayed = replayShift([openShift("s-e01"), ...extra]);
  if (!replayed) throw new Error("not opened");
  return replayed;
}

const pay = (
  id: string,
  method: PaymentMethod,
  amount: number,
  extra: {
    rounding?: number;
    tendered?: number;
    change?: number;
    shiftId?: string | null;
    tender?: { id: string; name: string };
  } = {},
): OrderEvent =>
  ev(id, "order.payment_recorded", {
    paymentId: `p-${id}`,
    method,
    amount: sen(amount),
    rounding: sen(extra.rounding ?? 0),
    ...(extra.tendered !== undefined && { tendered: sen(extra.tendered) }),
    ...(extra.change !== undefined && { change: sen(extra.change) }),
    ...(extra.shiftId !== null && { shiftId: extra.shiftId ?? "s1" }),
    ...(extra.tender && { tender: extra.tender }),
  });

const close = (id: string, receiptNumber: string, shiftId: string | null = "s1") =>
  ev(id, "order.closed", { receiptNumber, ...(shiftId && { shiftId }) });

/** Three orders closed in shift s1: cash with rounding, card with a void and discount, split. */
function seededOrders(): Order[] {
  return [
    // V1: RM18.68, paid RM18.70 in cash (rounding +2 sen), change RM1.30.
    order("A", [
      open("a1"),
      addItem("a2", "l1", 1290),
      addItem("a3", "l2", 320),
      pay("a4", "cash", 1870, { rounding: 2, tendered: 2000, change: 130 }),
      close("a5", "KL1-T1-0001"),
    ]),
    // Takeaway, no service charge: one SR8 and two SR6 items, one voided, 10% off the bill.
    order("B", [
      open("b1", { channel: "takeaway", serviceChargeBasisPoints: 0 }),
      addItem("b2", "l1", 250, "SR8"),
      addItem("b3", "l2", 1000),
      addItem("b4", "l3", 450),
      ev("b5", "order.item_voided", { lineId: "l3", reason: "Out of stock" }),
      ev("b6", "order.discount_applied", {
        target: { kind: "bill" },
        discount: { type: "percent", basisPoints: 1000 },
      }),
      pay("b7", "card", 1197),
      close("b8", "KL1-T1-0002"),
    ]),
    // RM20 item with RM3 off the line; RM10 cash part-payment (never rounded), rest by QR.
    order("C", [
      open("c1"),
      addItem("c2", "l1", 2000),
      ev("c3", "order.discount_applied", {
        target: { kind: "line", lineId: "l1" },
        discount: { type: "amount", amount: sen(300) },
      }),
      pay("c4", "cash", 1000, { tendered: 1000, change: 0 }),
      pay("c5", "qr", 972),
      close("c6", "KL1-T1-0003"),
    ]),
  ];
}

describe("shiftReport", () => {
  it("totals equal the sum of the shift's orders (seeded Z-report)", () => {
    const orders = seededOrders();
    const report = shiftReport(
      shift(cashIn("s-e02", 5000), cashOut("s-e03", 1250), closeShift("s-e04", 26600)),
      orders,
    );
    const bills = orders.map(orderBill);
    const total = (pick: (bill: (typeof bills)[number]) => Money) => sum(bills.map(pick));

    expect(report.kind).toBe("Z");
    expect(report.sales).toEqual({
      orders: 3,
      itemsTotal: total((bill) => bill.itemsTotal),
      discountTotal: total((bill) => bill.discountTotal),
      subtotal: total((bill) => bill.subtotal),
      serviceCharge: total((bill) => bill.serviceCharge),
      taxes: [
        { code: "SR6", kind: "standard", rateBasisPoints: 600, taxableAmount: 4210, tax: 253 },
        { code: "SR8", kind: "standard", rateBasisPoints: 800, taxableAmount: 225, tax: 18 },
      ],
      taxTotal: total((bill) => bill.taxTotal),
      total: total((bill) => bill.total),
    });
    // The same figures by hand.
    expect(report.sales).toMatchObject({
      itemsTotal: 4860,
      discountTotal: 425,
      subtotal: 4435,
      serviceCharge: 331,
      taxTotal: 271,
      total: 5037,
    });
    expect(report.rounding).toBe(2);
    expect(report.tenders).toEqual([
      { method: "cash", count: 2, amount: 2870 },
      { method: "card", count: 1, amount: 1197 },
      { method: "qr", count: 1, amount: 972 },
    ]);
    // Everything collected is the orders' total plus cash rounding.
    expect(report.collected).toBe(sum([report.sales.total, report.rounding]));
    expect(report.refunds).toEqual([]);
    expect(report.refunded).toBe(0);
    expect(report.voids).toEqual({ count: 1, amount: 450 });
    expect(report.discounts).toEqual({ count: 2, amount: 425 });
    expect(report.cash).toEqual({
      openingFloat: 20000,
      sales: 2870,
      refunds: 0,
      paidIn: 5000,
      paidOut: 1250,
      expected: 26620,
      counted: 26600,
      variance: -20,
    });
  });

  it("is an X-report while the shift is open, without a count", () => {
    const report = shiftReport(shift(), seededOrders(), { openOrders: 2 });
    expect(report.kind).toBe("X");
    expect(report.openOrders).toBe(2);
    expect(report.closed).toBeUndefined();
    expect(report.cash).toEqual({
      openingFloat: 20000,
      sales: 2870,
      refunds: 0,
      paidIn: 0,
      paidOut: 0,
      expected: 22870,
    });
  });

  it("counts sales where the order closed and money where it moved", () => {
    const orders = [
      // Paid by card in s1, still open: the payment counts, the sale does not yet.
      order("D", [open("d1"), addItem("d2", "l1", 1290), pay("d3", "card", 500)]),
      // Sold in shift s0, refunded in cash during s1.
      order("E", [
        open("e1"),
        addItem("e2", "l1", 1290),
        pay("e3", "card", 1550, { shiftId: "s0" }),
        close("e4", "KL1-T1-0004", "s0"),
        ev("e5", "order.refunded", {
          refundId: "r1",
          method: "cash",
          amount: sen(300),
          reason: "Cold food",
          shiftId: "s1",
        }),
      ]),
      // Closed with no shift (shifts switched off on that device).
      order("F", [
        open("f1"),
        addItem("f2", "l1", 320),
        pay("f3", "qr", 387, { shiftId: null }),
        close("f4", "KL1-T1-0005", null),
      ]),
    ];
    const report = shiftReport(shift(), orders);
    expect(report.sales.orders).toBe(0);
    expect(report.sales.total).toBe(0);
    expect(report.sales.taxes).toEqual([]);
    expect(report.tenders).toEqual([{ method: "card", count: 1, amount: 500 }]);
    expect(report.refunds).toEqual([{ method: "cash", count: 1, amount: 300 }]);
    expect(report.refunded).toBe(300);
    expect(report.cash).toMatchObject({ sales: 0, refunds: 300, expected: 19700 });
  });

  it("keeps one tax row per code and rate, ordered by code", () => {
    const item = (id: string, lineId: string, code: string, rateBasisPoints: number) =>
      ev(id, "order.item_added", {
        lineId,
        productId: lineId,
        name: lineId,
        unitPrice: sen(1000),
        quantity: 1,
        modifiers: [],
        tax: { code, kind: "standard", rateBasisPoints },
        serviceCharge: false,
      });
    const sold = (orderId: string, ...items: OrderEvent[]) =>
      order(orderId, [
        open(`${orderId.toLowerCase()}0`),
        ...items,
        close(`${orderId.toLowerCase()}9`, orderId),
      ]);
    const report = shiftReport(shift(), [
      sold("G", item("g1", "l1", "SR8", 800), item("g2", "l2", "SR6", 800)),
      // The SR6 rate changed during the shift: old orders keep their snapshot.
      sold("H", item("h1", "l1", "SR6", 600), item("h2", "l2", "SR8", 800)),
    ]);
    expect(
      report.sales.taxes.map(({ code, rateBasisPoints, tax }) => [code, rateBasisPoints, tax]),
    ).toEqual([
      ["SR6", 600, 60],
      ["SR6", 800, 80],
      ["SR8", 800, 160],
    ]);
  });

  it("lists payment types on their own rows within their method (M12)", () => {
    const maybank = { id: "t-maybank", name: "Maybank card" };
    const stripe = { id: "stripe:reader", name: "Card reader" };
    const report = shiftReport(shift(), [
      order("P", [
        open("p1", { serviceChargeBasisPoints: 0 }),
        addItem("p2", "l1", 1000),
        pay("p3", "card", 300, { tender: maybank }),
        pay("p4", "card", 200),
        pay("p5", "card", 400, { tender: stripe }),
        pay("p6", "card", 100, { tender: maybank }),
        pay("p7", "cash", 60),
        close("p8", "KL1-T1-0009"),
      ]),
    ]);
    expect(report.tenders).toEqual([
      { method: "cash", count: 1, amount: 60 },
      { method: "card", count: 1, amount: 200 },
      { method: "card", count: 2, amount: 400, tender: maybank },
      { method: "card", count: 1, amount: 400, tender: stripe },
    ]);
    expect(report.collected).toBe(1060);
  });

  it("keeps the shift's details", () => {
    const report = shiftReport(shift(closeShift("s-e02", 20000)), []);
    expect(report).toMatchObject({
      shiftId: "s1",
      number: 1,
      deviceId: "dev-1",
      opened: { at: "2026-10-27T08:00:00+08:00", by: "staff-1" },
      closed: { at: "2026-10-27T08:00:00+08:00", by: "staff-1" },
      openOrders: 0,
      cash: { expected: 20000, counted: 20000, variance: 0 },
    });
  });
});

describe("shiftReport with split bills and moved items (ADR 0025)", () => {
  it("counts a split order once, with each part's tenders and cash rounding", () => {
    const partPay = (
      id: string,
      method: PaymentMethod,
      amount: number,
      partId: string,
      rounding = 0,
    ) =>
      ev(id, "order.payment_recorded", {
        paymentId: `p-${id}`,
        method,
        amount: sen(amount),
        rounding: sen(rounding),
        partId,
        shiftId: "s1",
      });
    const split = order("S", [
      open("s01"),
      addItem("s02", "l1", 1290),
      addItem("s03", "l2", 320),
      ev("s04", "order.split_set", {
        split: { by: "equal", parts: [{ partId: "a" }, { partId: "b" }] },
      }),
      partPay("s05", "cash", 935, "a", 1),
      ev("s06", "order.part_closed", { partId: "a", receiptNumber: "KL1-T1-0004", shiftId: "s1" }),
      partPay("s07", "card", 934, "b"),
      ev("s08", "order.part_closed", { partId: "b", receiptNumber: "KL1-T1-0004", shiftId: "s1" }),
      close("s09", "KL1-T1-0004"),
    ]);
    // Table 2's order moved onto table 1's and was cancelled: only table 1's order is a sale.
    const moved = order("M", [
      open("m01"),
      addItem("m02", "l1", 500),
      ev("m03", "order.items_moved_out", {
        moveId: "mv",
        toOrderId: "T",
        lines: [{ lineId: "l1", quantity: 1 }],
      }),
      ev("m04", "order.cancelled", { reason: "merged", mergedInto: "T" }),
    ]);
    const target = order("T", [
      open("t01", { serviceChargeBasisPoints: 0 }),
      ev("t02", "order.items_moved_in", {
        moveId: "mv",
        fromOrderId: "M",
        lines: [{ ...itemPayload("n1", 500), fromLineId: "l1" }],
      }),
      pay("t03", "card", 530),
      close("t04", "KL1-T1-0005"),
    ]);
    const report = shiftReport(shift(), [split, moved, target]);
    expect(report.sales.orders).toBe(2);
    expect(report.sales.total).toBe(1868 + 530);
    expect(report.tenders).toEqual([
      { method: "cash", count: 1, amount: 935 },
      { method: "card", count: 2, amount: 934 + 530 },
    ]);
    expect(report.rounding).toBe(1);
    expect(report.cash.sales).toBe(935);
    expect(report.voids).toEqual({ count: 0, amount: 0 });
  });
});
