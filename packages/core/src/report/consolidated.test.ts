import { describe, expect, it } from "vitest";
import type { OrderEvent } from "../events";
import { sen } from "../money";
import { addItem, ev, open } from "../order/events.testkit";
import { refundLines } from "../order/refund";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { consolidate, consolidatedTotals, receiptSeries } from "./consolidated";
import { salesReport } from "./sales";

const on = (date: string, time = "12:00:00") => ({ occurredAt: `${date}T${time}+08:00` });

type Sale = {
  date: string;
  receipt: string;
  items?: [price: number, taxCode: string][];
  pricing?: "exclusive" | "inclusive";
  serviceCharge?: number;
  rounding?: number;
};

/** A paid and closed order; amounts in sen. */
function sale(orderId: string, s: Sale, more: OrderEvent[] = []): Order {
  const items = s.items ?? [[1290, "SR6"]];
  const events: OrderEvent[] = [
    {
      ...open("a0", {
        pricing: s.pricing ?? "exclusive",
        serviceChargeBasisPoints: s.serviceCharge ?? 0,
      }),
      ...on(s.date, "11:00:00"),
    },
    ...items.map(([price, code], i) => ({
      ...addItem(`a${i + 1}`, `l${i + 1}`, price, code),
      ...on(s.date, "11:00:00"),
    })),
    ev(
      "b",
      "order.payment_recorded",
      {
        paymentId: `${orderId}-p`,
        method: "cash",
        amount: sen(0),
        rounding: sen(s.rounding ?? 0),
      },
      on(s.date),
    ),
    ev("c", "order.closed", { receiptNumber: s.receipt }, on(s.date)),
    ...more,
  ];
  return replayOrder(events.map((event) => ({ ...event, orderId }))) as Order;
}

const october = { from: "2026-10-01", to: "2026-10-31" };

describe("receiptSeries", () => {
  it("is the receipt number without its count", () => {
    expect(receiptSeries("KL1-T2-0042")).toBe("KL1-T2");
    expect(receiptSeries("KL1-T2-0042/2")).toBe("KL1-T2");
    expect(receiptSeries("0042")).toBe("0042");
  });
});

describe("consolidate", () => {
  it("adds up each device's day by tax code, with service charge and rounding", () => {
    const orders = [
      // V1: 12.90 + 3.20 SR6, 10% service charge 1.61, SST 0.97, total 18.68, rounded +2 sen.
      sale("a", {
        date: "2026-10-01",
        receipt: "KL1-T1-0001",
        items: [
          [1290, "SR6"],
          [320, "SR6"],
        ],
        serviceCharge: 1000,
        rounding: 2,
      }),
      sale("b", {
        date: "2026-10-01",
        receipt: "KL1-T1-0002",
        items: [
          [1000, "SR8"],
          [500, "NT"],
        ],
      }),
      sale("c", { date: "2026-10-01", receipt: "KL1-T2-0001" }),
      sale("d", { date: "2026-10-02", receipt: "KL1-T1-0001", rounding: -2 }),
      sale("e", { date: "2026-11-01", receipt: "KL1-T1-0001" }),
    ];
    const result = consolidate(orders, october, { refunds: "net" });
    expect(result.orders).toBe(4);
    expect(result.days).toEqual([
      {
        series: "KL1-T1",
        date: "2026-10-01",
        receipts: { first: "KL1-T1-0001", last: "KL1-T1-0002", count: 2 },
        taxes: [
          { code: "NT", kind: "not_taxable", rateBasisPoints: 0, amount: 500, tax: 0 },
          { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: 1610, tax: 97 },
          { code: "SR8", kind: "standard", rateBasisPoints: 800, amount: 1000, tax: 80 },
        ],
        serviceCharge: 161,
        rounding: 2,
      },
      {
        series: "KL1-T1",
        date: "2026-10-02",
        receipts: { first: "KL1-T1-0001", last: "KL1-T1-0001", count: 1 },
        taxes: [{ code: "SR6", kind: "standard", rateBasisPoints: 600, amount: 1290, tax: 77 }],
        serviceCharge: 0,
        rounding: -2,
      },
      {
        series: "KL1-T2",
        date: "2026-10-01",
        receipts: { first: "KL1-T2-0001", last: "KL1-T2-0001", count: 1 },
        taxes: [{ code: "SR6", kind: "standard", rateBasisPoints: 600, amount: 1290, tax: 77 }],
        serviceCharge: 0,
        rounding: 0,
      },
    ]);
    expect(result.totals).toEqual({
      taxes: [
        { code: "NT", kind: "not_taxable", rateBasisPoints: 0, amount: 500, tax: 0 },
        { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: 4190, tax: 251 },
        { code: "SR8", kind: "standard", rateBasisPoints: 800, amount: 1000, tax: 80 },
      ],
      net: 5690,
      serviceCharge: 161,
      taxTotal: 331,
      total: 6182,
      rounding: 0,
      payable: 6182,
    });

    // It agrees with the sales report for the same month, to the sen.
    const report = salesReport(orders, october);
    expect(result.totals.total).toBe(report.sales.total);
    expect(result.totals.taxTotal).toBe(report.sales.taxTotal);
    expect(result.totals.serviceCharge).toBe(report.sales.serviceCharge);
    expect(result.totals.rounding).toBe(report.rounding);
  });

  it("reports amounts without tax when prices include it", () => {
    const orders = [
      sale("a", {
        date: "2026-10-05",
        receipt: "KL1-T1-0001",
        pricing: "inclusive",
        items: [[1060, "SR6"]],
      }),
    ];
    const [day] = consolidate(orders, october, { refunds: "net" }).days;
    expect(day?.taxes).toEqual([
      { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: 1000, tax: 60 },
    ]);
    expect(consolidatedTotals(day ? [day] : []).total).toBe(1060);
  });

  it("orders receipt numbers by their count, and counts split parts' receipts", () => {
    const many = Array.from({ length: 3 }, (_, i) =>
      sale(`o${i}`, { date: "2026-10-03", receipt: `KL1-T1-${["9999", "10000", "0998"][i]}` }),
    );
    const split = replayOrder(
      [
        { ...open("a0", { serviceChargeBasisPoints: 0 }), ...on("2026-10-03") },
        { ...addItem("a1", "l1", 1000), ...on("2026-10-03") },
        ev(
          "b1",
          "order.split_set",
          { split: { by: "equal", parts: [{ partId: "x" }, { partId: "y" }] } },
          on("2026-10-03"),
        ),
        ev(
          "b2",
          "order.part_closed",
          { partId: "x", receiptNumber: "KL1-T1-0500" },
          on("2026-10-03"),
        ),
        ev(
          "b3",
          "order.part_closed",
          { partId: "y", receiptNumber: "KL1-T1-0501" },
          on("2026-10-03"),
        ),
        ev("c", "order.closed", { receiptNumber: "KL1-T1-0501" }, on("2026-10-03")),
      ].map((event) => ({ ...event, orderId: "split" })),
    ) as Order;
    const [day] = consolidate([...many, split], october, { refunds: "net" }).days;
    expect(day?.receipts).toEqual({ first: "KL1-T1-0500", last: "KL1-T1-10000", count: 5 });
    expect(day?.taxes[0]).toMatchObject({ amount: 1000 + 3 * 1290 });
  });

  it("nets refunds taken within the month, and leaves the rest for refund notes", () => {
    const refund = (
      order: Order,
      id: string,
      date: string,
      lineIds: string[] | null,
    ): OrderEvent => {
      const lines = lineIds
        ? refundLines(
            order,
            lineIds.map((lineId) => ({ lineId, quantity: 1 })),
          )
        : undefined;
      return ev(
        id,
        "order.refunded",
        {
          refundId: id,
          method: "cash",
          amount: sen(100),
          reason: "Cold",
          rounding: sen(1),
          ...(lines ? { lines } : { lineIds: ["l1"] }),
        },
        on(date, "15:00:00"),
      );
    };
    const base: Sale = {
      date: "2026-10-10",
      receipt: "KL1-T1-0001",
      items: [
        [1290, "SR6"],
        [320, "SR8"],
      ],
      serviceCharge: 1000,
    };
    const unrefunded = sale("a", base);
    const a = sale("a", base, [refund(unrefunded, "r1", "2026-10-11", ["l1"])]);
    const b = sale("b", { ...base, receipt: "KL1-T1-0002" }, [
      refund(unrefunded, "r2", "2026-11-02", ["l1"]),
    ]);
    const c = sale("c", { ...base, receipt: "KL1-T1-0003" }, [
      refund(unrefunded, "r3", "2026-10-12", null),
    ]);
    const gross = consolidate([a, b, c], october, { refunds: "gross" });
    const net = consolidate([a, b, c], october, { refunds: "net" });
    expect(gross.refunds).toEqual({ netted: 0, notNetted: 2 });
    expect(net.refunds).toEqual({ netted: 1, notNetted: 1 });
    const sr6 = (result: typeof net) => result.days[0]?.taxes.find((tax) => tax.code === "SR6");
    expect(sr6(gross)).toMatchObject({ amount: 3 * 1290, tax: 3 * 77 });
    expect(sr6(net)).toMatchObject({ amount: 2 * 1290, tax: 2 * 77 });
    expect(net.days[0]?.serviceCharge).toBe((gross.days[0]?.serviceCharge ?? 0) - 129);
    expect(net.days[0]?.rounding).toBe(-1);
    expect(net.totals.total).toBe(gross.totals.total - (1290 + 77 + 129));
  });

  it("leaves out orders invoiced on their own, open and cancelled orders", () => {
    const opened = replayOrder([{ ...open("e0"), ...on("2026-10-04"), orderId: "open" }]) as Order;
    const cancelled = replayOrder(
      [
        { ...open("e0"), ...on("2026-10-04") },
        ev("x", "order.cancelled", { reason: "Mistake" }, on("2026-10-04")),
      ].map((event) => ({ ...event, orderId: "cancelled" })),
    ) as Order;
    const orders = [
      sale("a", { date: "2026-10-04", receipt: "KL1-T1-0001" }),
      sale("b", { date: "2026-10-04", receipt: "KL1-T1-0002" }),
      opened,
      cancelled,
    ];
    const result = consolidate(orders, october, { refunds: "net", exclude: new Set(["b"]) });
    expect(result.orders).toBe(1);
    expect(result.excluded).toBe(1);
    expect(result.days[0]?.receipts.count).toBe(1);
    expect(consolidate([], october, { refunds: "net" })).toMatchObject({
      days: [],
      orders: 0,
      totals: { total: 0, payable: 0 },
    });
  });

  it("keeps a rate change apart, and nets a card refund without rounding", () => {
    // An order from before a rate change, and one after it, on the same day.
    const added = addItem("a1", "l1", 1000);
    const oldRate = replayOrder(
      [
        { ...open("a0", { serviceChargeBasisPoints: 0 }), ...on("2026-10-06") },
        {
          ...added,
          ...on("2026-10-06"),
          payload: {
            ...added.payload,
            tax: { code: "SR6", kind: "standard", rateBasisPoints: 500 },
          },
        } as OrderEvent,
        ev("c", "order.closed", { receiptNumber: "KL1-T1-0001" }, on("2026-10-06")),
      ].map((event) => ({ ...event, orderId: "old" })),
    ) as Order;
    const base: Sale = { date: "2026-10-06", receipt: "KL1-T1-0002" };
    const lines = refundLines(sale("new", base), [{ lineId: "l1", quantity: 1 }]);
    const refund = ev(
      "r",
      "order.refunded",
      { refundId: "r", method: "card", amount: sen(1367), reason: "Cold", lines },
      on("2026-10-07"),
    );
    const [day] = consolidate([oldRate, sale("new", base, [refund])], october, {
      refunds: "net",
    }).days;
    expect(day?.taxes).toEqual([
      { code: "SR6", kind: "standard", rateBasisPoints: 500, amount: 1000, tax: 50 },
      { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: 0, tax: 0 },
    ]);
    expect(day?.rounding).toBe(0);
  });

  it("refuses a malformed period", () => {
    expect(() =>
      consolidate([], { from: "2026-10-31", to: "2026-10-01" }, { refunds: "net" }),
    ).toThrow(RangeError);
  });
});
