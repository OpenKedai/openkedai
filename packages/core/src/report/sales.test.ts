import { describe, expect, it } from "vitest";
import type { OrderEvent, PaymentMethod } from "../events";
import { type Money, sen, sum } from "../money";
import { orderBill } from "../order/bill";
import { addItem, ev, open } from "../order/events.testkit";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { localDate, salesReport } from "./sales";

function order(orderId: string, events: OrderEvent[]): Order {
  const replayed = replayOrder(events.map((event) => ({ ...event, orderId })));
  if (!replayed) throw new Error("not opened");
  return replayed;
}

const on = (date: string, time = "12:00:00") => ({ occurredAt: `${date}T${time}+08:00` });

const pay = (
  id: string,
  date: string,
  method: PaymentMethod,
  amount: number,
  extra: { rounding?: number; tender?: { id: string; name: string } } = {},
): OrderEvent =>
  ev(
    id,
    "order.payment_recorded",
    {
      paymentId: `p-${id}`,
      method,
      amount: sen(amount),
      rounding: sen(extra.rounding ?? 0),
      ...(extra.tender && { tender: extra.tender }),
    },
    on(date),
  );

const close = (id: string, date: string, receiptNumber: string, time?: string) =>
  ev(id, "order.closed", { receiptNumber }, on(date, time));

const item = (
  id: string,
  lineId: string,
  price: number,
  date: string,
  { taxCode = "SR6", productId = `product-${lineId}`, name = `Item ${lineId}` } = {},
): OrderEvent => {
  const added = addItem(id, lineId, price, taxCode);
  return { ...added, ...on(date), payload: { ...added.payload, productId, name } } as OrderEvent;
};

/**
 * A: V1 closed on the 1st, paid in cash with +2 sen rounding.
 * B: takeaway closed on the 2nd: a voided line, 10% off, paid with a plugin tender.
 * C: paid on the 2nd, closed just after midnight on the 3rd, refunded on the 4th.
 * D: opened on the 3rd and still open.
 * E: closed on the 5th, outside the period.
 */
function seededOrders(): Order[] {
  return [
    order("A", [
      open("a1"),
      item("a2", "l1", 1290, "2026-11-01"),
      item("a3", "l2", 320, "2026-11-01"),
      pay("a4", "2026-11-01", "cash", 1870, { rounding: 2 }),
      close("a5", "2026-11-01", "K1-T1-0001"),
    ]),
    order("B", [
      open("b1", { channel: "takeaway", serviceChargeBasisPoints: 0 }),
      item("b2", "l1", 250, "2026-11-02", { taxCode: "SR8" }),
      item("b3", "l2", 1000, "2026-11-02"),
      item("b4", "l3", 450, "2026-11-02"),
      ev("b5", "order.item_voided", { lineId: "l3", reason: "Out of stock" }, on("2026-11-02")),
      ev(
        "b6",
        "order.discount_applied",
        { target: { kind: "bill" }, discount: { type: "percent", basisPoints: 1000 } },
        on("2026-11-02"),
      ),
      pay("b7", "2026-11-02", "ewallet", 1197, { tender: { id: "grab:grabpay", name: "GrabPay" } }),
      close("b8", "2026-11-02", "K1-T1-0002"),
    ]),
    order("C", [
      open("c1"),
      item("c2", "l1", 1290, "2026-11-02"),
      pay("c3", "2026-11-02", "card", 1496),
      close("c4", "2026-11-03", "K1-T2-0001", "00:05:00"),
      ev(
        "c5",
        "order.refunded",
        { refundId: "r1", method: "card", amount: sen(1496), reason: "Cold" },
        on("2026-11-04"),
      ),
    ]),
    order("D", [open("d1"), item("d2", "l1", 320, "2026-11-03")]),
    order("E", [
      open("e1"),
      item("e2", "l1", 320, "2026-11-05"),
      pay("e3", "2026-11-05", "qr", 387),
      close("e4", "2026-11-05", "K1-T1-0003"),
    ]),
  ];
}

describe("localDate", () => {
  it("is the date where the event happened, from its offset", () => {
    expect(localDate("2026-11-03T00:05:00+08:00")).toBe("2026-11-03");
    expect(localDate("2026-11-02T23:59:59-05:00")).toBe("2026-11-02");
  });
});

describe("salesReport", () => {
  it("counts orders where they closed, money where it moved, within the period", () => {
    const orders = seededOrders();
    const report = salesReport(orders, { from: "2026-11-01", to: "2026-11-04" });
    const closed = orders.filter((o) => ["A", "B", "C"].includes(o.id));
    const bills = closed.map(orderBill);
    const total = (pick: (bill: (typeof bills)[number]) => Money) => sum(bills.map(pick));

    expect(report.from).toBe("2026-11-01");
    expect(report.to).toBe("2026-11-04");
    expect(report.sales).toEqual({
      orders: 3,
      itemsTotal: total((bill) => bill.itemsTotal),
      discountTotal: total((bill) => bill.discountTotal),
      subtotal: total((bill) => bill.subtotal),
      serviceCharge: total((bill) => bill.serviceCharge),
      taxes: [
        { code: "SR6", kind: "standard", rateBasisPoints: 600, taxableAmount: 3800, tax: 228 },
        { code: "SR8", kind: "standard", rateBasisPoints: 800, taxableAmount: 225, tax: 18 },
      ],
      taxTotal: total((bill) => bill.taxTotal),
      total: total((bill) => bill.total),
    });
    // The same figures by hand: 18.68 + 11.97 + 14.96.
    expect(report.sales).toMatchObject({ subtotal: 4025, serviceCharge: 290, total: 4561 });
    expect(report.averageOrder).toBe(1520);

    expect(report.days).toEqual([
      {
        date: "2026-11-01",
        orders: 1,
        subtotal: 1610,
        serviceCharge: 161,
        taxTotal: 97,
        total: 1868,
      },
      {
        date: "2026-11-02",
        orders: 1,
        subtotal: 1125,
        serviceCharge: 0,
        taxTotal: 72,
        total: 1197,
      },
      {
        date: "2026-11-03",
        orders: 1,
        subtotal: 1290,
        serviceCharge: 129,
        taxTotal: 77,
        total: 1496,
      },
    ]);

    expect(report.channels).toEqual([
      { channel: "dine_in", orders: 2, total: 3364 },
      { channel: "takeaway", orders: 1, total: 1197 },
    ]);

    expect(report.tenders).toEqual([
      { method: "cash", count: 1, amount: 1870 },
      { method: "card", count: 1, amount: 1496 },
      {
        method: "ewallet",
        tender: { id: "grab:grabpay", name: "GrabPay" },
        count: 1,
        amount: 1197,
      },
    ]);
    expect(report.rounding).toBe(2);
    expect(report.collected).toBe(4563);
    // Collected is what the period's payments brought in, rounding included.
    expect(report.collected).toBe(sum(report.tenders.map((row) => row.amount)));
    expect(report.refunds).toEqual([{ method: "card", count: 1, amount: 1496 }]);
    expect(report.refunded).toBe(1496);
    expect(report.voids).toEqual({ count: 1, amount: 450 });
    expect(report.discounts).toEqual({ count: 1, amount: 125 });
  });

  it("totals a retail order on its own channel row", () => {
    const orders = [
      ...seededOrders(),
      order("R", [
        open("r1", { channel: "retail", serviceChargeBasisPoints: 0, pricing: "inclusive" }),
        item("r2", "l1", 450, "2026-11-02", { taxCode: "NT" }),
        pay("r3", "2026-11-02", "cash", 450),
        close("r4", "2026-11-02", "K1-T1-0009"),
      ]),
    ];
    const report = salesReport(orders, { from: "2026-11-01", to: "2026-11-04" });
    expect(report.channels).toEqual([
      { channel: "dine_in", orders: 2, total: 3364 },
      { channel: "takeaway", orders: 1, total: 1197 },
      { channel: "retail", orders: 1, total: 450 },
    ]);
  });

  it("totals items by product, best sellers first, adding up to the subtotal", () => {
    const report = salesReport(seededOrders(), { from: "2026-11-01", to: "2026-11-04" });
    expect(report.items).toEqual([
      {
        productId: "product-l1",
        name: "Item l1",
        quantity: 3,
        amount: 2830,
        discount: 25,
        net: 2805,
      },
      {
        productId: "product-l2",
        name: "Item l2",
        quantity: 2,
        amount: 1320,
        discount: 100,
        net: 1220,
      },
    ]);
    expect(sum(report.items.map((row) => row.net))).toBe(report.sales.subtotal);
  });

  it("keeps a renamed product on its own row, and counts quantities", () => {
    const report = salesReport(
      [
        order("F", [
          open("f1"),
          item("f2", "l1", 500, "2026-11-01", { productId: "kopi", name: "Kopi" }),
          item("f3", "l2", 500, "2026-11-01", { productId: "kopi", name: "Kopi O" }),
          ev("f4", "order.item_changed", { lineId: "l2", quantity: 2 }, on("2026-11-01")),
          pay("f5", "2026-11-01", "card", 1740),
          close("f6", "2026-11-01", "K1-T1-0009"),
        ]),
      ],
      { from: "2026-11-01", to: "2026-11-01" },
    );
    expect(report.items).toEqual([
      { productId: "kopi", name: "Kopi O", quantity: 2, amount: 1000, discount: 0, net: 1000 },
      { productId: "kopi", name: "Kopi", quantity: 1, amount: 500, discount: 0, net: 500 },
    ]);
  });

  it("leaves out orders and money outside the period", () => {
    const report = salesReport(seededOrders(), { from: "2026-11-04", to: "2026-11-04" });
    expect(report.sales.orders).toBe(0);
    expect(report.sales.total).toBe(0);
    expect(report.averageOrder).toBe(0);
    expect(report.days).toEqual([]);
    expect(report.items).toEqual([]);
    expect(report.tenders).toEqual([]);
    expect(report.collected).toBe(0);
    expect(report.refunded).toBe(1496);
  });

  it("rejects a period that ends before it starts or isn't made of dates", () => {
    expect(() => salesReport([], { from: "2026-11-02", to: "2026-11-01" })).toThrow(RangeError);
    expect(() => salesReport([], { from: "yesterday", to: "2026-11-01" })).toThrow(RangeError);
  });
});

describe("salesReport with split bills (ADR 0025)", () => {
  it("counts a split order once, its parts' payments by method, and only cash rounding", () => {
    const partPay = (
      id: string,
      method: PaymentMethod,
      amount: number,
      partId: string,
      rounding = 0,
    ) =>
      ev(
        id,
        "order.payment_recorded",
        { paymentId: `p-${id}`, method, amount: sen(amount), rounding: sen(rounding), partId },
        on("2026-10-01"),
      );
    const split = order("S", [
      open("s01"),
      item("s02", "l1", 1290, "2026-10-01"),
      item("s03", "l2", 320, "2026-10-01"),
      ev("s04", "order.split_set", {
        split: { by: "equal", parts: [{ partId: "a" }, { partId: "b" }, { partId: "c" }] },
      }),
      partPay("s05", "cash", 625, "a", 2),
      ev(
        "s06",
        "order.part_closed",
        { partId: "a", receiptNumber: "KL1-T1-0001" },
        on("2026-10-01"),
      ),
      partPay("s07", "card", 623, "b"),
      ev(
        "s08",
        "order.part_closed",
        { partId: "b", receiptNumber: "KL1-T1-0001" },
        on("2026-10-01"),
      ),
      partPay("s09", "cash", 620, "c", -2),
      ev(
        "s10",
        "order.part_closed",
        { partId: "c", receiptNumber: "KL1-T1-0001" },
        on("2026-10-01"),
      ),
      close("s11", "2026-10-01", "KL1-T1-0001"),
    ]);
    const report = salesReport([split], { from: "2026-10-01", to: "2026-10-01" });
    expect(report.sales.orders).toBe(1);
    expect(report.sales.total).toBe(1868);
    expect(report.tenders).toEqual([
      { method: "cash", count: 2, amount: 1245 },
      { method: "card", count: 1, amount: 623 },
    ]);
    expect(report.rounding).toBe(0);
    expect(report.collected).toBe(1868);
  });
});
