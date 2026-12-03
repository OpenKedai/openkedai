import { describe, expect, it } from "vitest";
import type { EventPayloads, OrderEvent } from "../events";
import { sen, sum } from "../money";
import { orderBill } from "../order/bill";
import { ev, itemPayload, open } from "../order/events.testkit";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { salesReport } from "../report/sales";
import { type StaffSales, salesByStaff, sellerOf } from "./sales";

const period = { from: "2026-11-01", to: "2026-11-30" };
const at = (date: string) => ({ occurredAt: `${date}T12:00:00+08:00` });

function order(orderId: string, events: OrderEvent[]): Order {
  const replayed = replayOrder(events.map((event) => ({ ...event, orderId })));
  if (!replayed) throw new Error("not opened");
  return replayed;
}

/** A line added by `by`, optionally credited to `soldBy`. */
function item(
  id: string,
  lineId: string,
  price: number,
  by: string,
  extra: Partial<EventPayloads["order.item_added"]> = {},
): OrderEvent {
  return ev(
    id,
    "order.item_added",
    { ...itemPayload(lineId, price), ...extra },
    { staffId: by, ...at("2026-11-02") },
  );
}

const takeaway = (id: string) => open(id, { channel: "takeaway", serviceChargeBasisPoints: 0 });
const close = (id: string, date = "2026-11-02") =>
  ev(id, "order.closed", { receiptNumber: `R-${id}` }, at(date));
const billDiscount = (id: string, amount: number) =>
  ev(id, "order.discount_applied", {
    target: { kind: "bill" },
    discount: { type: "amount", amount: sen(amount) },
  });
const row = (rows: StaffSales[], staffId: string) => rows.find((r) => r.staffId === staffId);

describe("sellerOf (ADR 0034)", () => {
  it("is the staff member credited on the line, else the one who added it", () => {
    const sold = order("X", [
      takeaway("x1"),
      item("x2", "l1", 1000, "ali"),
      item("x3", "l2", 500, "ali", { soldBy: "siti" }),
    ]);
    expect(sold.lines.map(sellerOf)).toEqual(["ali", "siti"]);
  });

  it("follows a change of seller, which changes no total and keeps a split and printed bill", () => {
    const before = [
      takeaway("x1"),
      item("x2", "l1", 1000, "ali"),
      item("x3", "l2", 500, "ali"),
      ev("x4", "order.split_set", {
        split: { by: "equal", parts: [{ partId: "p1" }, { partId: "p2" }] },
      }),
      ev("x5", "order.bill_printed", {}),
    ];
    const changed = order("X", [
      ...before,
      ev("x6", "order.item_changed", { lineId: "l2", soldBy: "siti" }, { staffId: "manager" }),
    ]);
    const unchanged = order("X", before);
    expect(changed.lines.map(sellerOf)).toEqual(["ali", "siti"]);
    expect(orderBill(changed)).toEqual(orderBill(unchanged));
    expect(changed.split).toEqual(unchanged.split);
    expect(changed.billPrinted).toEqual(unchanged.billPrinted);
  });

  it("keeps the seller when items move to another order", () => {
    const moved = order("Y", [
      takeaway("y1"),
      ev(
        "y2",
        "order.items_moved_in",
        {
          moveId: "m1",
          fromOrderId: "X",
          lines: [
            { ...itemPayload("n1", 500), soldBy: "siti", fromLineId: "l2" },
            { ...itemPayload("n2", 300), fromLineId: "l3" },
          ],
        },
        { staffId: "mover" },
      ),
    ]);
    expect(moved.lines.map(sellerOf)).toEqual(["siti", "mover"]);
  });
});

describe("salesByStaff (ADR 0034)", () => {
  it("credits each line's net and tax to its seller", () => {
    const rows = salesByStaff(
      [
        order("X", [
          takeaway("x1"),
          item("x2", "l1", 1000, "ali"),
          item("x3", "l2", 500, "ali", { soldBy: "siti" }),
          close("x4"),
        ]),
      ],
      period,
    );
    expect(rows).toEqual([
      {
        staffId: "ali",
        orders: 1,
        quantity: 1,
        amount: 1000,
        discount: 0,
        net: 1000,
        tax: 60,
        refundedQuantity: 0,
        refunded: 0,
        refundedTax: 0,
        sales: 1000,
        salesExTax: 1000,
      },
      {
        staffId: "siti",
        orders: 1,
        quantity: 1,
        amount: 500,
        discount: 0,
        net: 500,
        tax: 30,
        refundedQuantity: 0,
        refunded: 0,
        refundedTax: 0,
        sales: 500,
        salesExTax: 500,
      },
    ]);
  });

  it("shares a bill discount across sellers by line, the odd sen to the largest line", () => {
    const rows = salesByStaff(
      [
        order("X", [
          takeaway("x1"),
          item("x2", "l1", 1000, "ali"),
          item("x3", "l2", 500, "siti"),
          billDiscount("x4", 100),
          close("x5"),
        ]),
      ],
      period,
    );
    expect(row(rows, "ali")).toMatchObject({ discount: 67, net: 933, sales: 933 });
    expect(row(rows, "siti")).toMatchObject({ discount: 33, net: 467, sales: 467 });
  });

  it("leaves out voided lines and service charge, and takes SST out of inclusive prices", () => {
    const rows = salesByStaff(
      [
        order("Z", [
          open("z1", { pricing: "inclusive", serviceChargeBasisPoints: 1000 }),
          item("z2", "l1", 1060, "ali"),
          item("z3", "l2", 500, "siti"),
          ev("z4", "order.item_voided", { lineId: "l2", reason: "Wrong item" }),
          close("z5"),
        ]),
      ],
      period,
    );
    expect(rows).toHaveLength(1);
    expect(row(rows, "ali")).toMatchObject({ net: 1060, tax: 60, sales: 1060, salesExTax: 1000 });
  });

  it("counts units, orders, and only orders closed in the period", () => {
    const rows = salesByStaff(
      [
        order("A", [
          takeaway("a1"),
          item("a2", "l1", 100, "ali", { quantity: 3 }),
          item("a3", "l2", 100, "ali"),
          close("a4"),
        ]),
        order("B", [takeaway("b1"), item("b2", "l1", 100, "ali"), close("b3")]),
        order("C", [takeaway("c1"), item("c2", "l1", 100, "ali")]),
        order("D", [takeaway("d1"), item("d2", "l1", 100, "ali"), close("d3", "2026-12-01")]),
      ],
      period,
    );
    expect(row(rows, "ali")).toMatchObject({ orders: 2, quantity: 5, net: 500 });
  });

  it("takes refunds off the seller of each refunded line, on the day they were given", () => {
    const sold = [
      takeaway("x1"),
      item("x2", "l1", 1000, "ali"),
      item("x3", "l2", 500, "siti", { quantity: 2 }),
      close("x4", "2026-10-31"),
    ];
    const refund = ev(
      "x5",
      "order.refunded",
      {
        refundId: "r1",
        method: "cash",
        amount: sen(530),
        reason: "Spilt",
        lines: [{ lineId: "l2", quantity: 1, net: sen(500), tax: sen(30), serviceCharge: sen(0) }],
      },
      at("2026-11-03"),
    );
    const rows = salesByStaff([order("X", [...sold, refund])], period);
    // Sold in October, refunded in November: only the refund counts in November.
    expect(rows).toEqual([
      {
        staffId: "siti",
        orders: 0,
        quantity: 0,
        amount: 0,
        discount: 0,
        net: 0,
        tax: 0,
        refundedQuantity: 1,
        refunded: 500,
        refundedTax: 30,
        sales: -500,
        salesExTax: -500,
      },
    ]);
    const october = salesByStaff([order("X", [...sold, refund])], {
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(row(october, "siti")).toMatchObject({ net: 1000, tax: 60, refunded: 0, sales: 1000 });
  });

  it("refunds inclusive prices without their SST in the figures before tax", () => {
    const rows = salesByStaff(
      [
        order("Z", [
          open("z1", { pricing: "inclusive", serviceChargeBasisPoints: 0 }),
          item("z2", "l1", 1060, "ali"),
          close("z3"),
          ev(
            "z4",
            "order.refunded",
            {
              refundId: "r1",
              method: "card",
              amount: sen(1060),
              reason: "Cold",
              lines: [
                { lineId: "l1", quantity: 1, net: sen(1060), tax: sen(60), serviceCharge: sen(0) },
              ],
            },
            at("2026-11-03"),
          ),
        ]),
      ],
      period,
    );
    expect(row(rows, "ali")).toMatchObject({ sales: 0, salesExTax: 0, tax: 60, refundedTax: 60 });
  });

  it("reads refunds written before refunds had lines as whole lines", () => {
    const sold = [
      takeaway("x1"),
      item("x2", "l1", 1000, "ali"),
      item("x3", "l2", 500, "siti"),
      close("x4"),
    ];
    const legacy = (payload: Partial<EventPayloads["order.refunded"]>) =>
      ev(
        "x5",
        "order.refunded",
        {
          refundId: "r1",
          method: "cash",
          amount: sen(530),
          reason: "Old refund",
          ...payload,
        },
        at("2026-11-03"),
      );
    const byIds = salesByStaff([order("X", [...sold, legacy({ lineIds: ["l2"] })])], period);
    expect(row(byIds, "ali")).toMatchObject({ refunded: 0, sales: 1000 });
    expect(row(byIds, "siti")).toMatchObject({ refundedQuantity: 1, refunded: 500, sales: 0 });

    const whole = salesByStaff([order("X", [...sold, legacy({})])], period);
    expect(whole.map((r) => [r.staffId, r.sales, r.refundedTax])).toEqual([
      ["ali", 0, 60],
      ["siti", 0, 30],
    ]);
  });

  it("adds up to the sales report's item totals", () => {
    const orders = [
      order("X", [
        open("x1"),
        item("x2", "l1", 1290, "ali", { quantity: 2 }),
        item("x3", "l2", 320, "siti"),
        item("x4", "l3", 450, "ali", { soldBy: "chong" }),
        billDiscount("x5", 333),
        close("x6"),
      ]),
      order("Y", [
        open("y1", { pricing: "inclusive" }),
        item("y2", "l1", 777, "siti"),
        ev("y3", "order.discount_applied", {
          target: { kind: "bill" },
          discount: { type: "percent", basisPoints: 1250 },
        }),
        close("y4"),
      ]),
    ];
    const rows = salesByStaff(orders, period);
    const report = salesReport(orders, period);
    const total = (pick: (r: StaffSales) => number) => sum(rows.map((r) => sen(pick(r))));
    expect(total((r) => r.net)).toBe(sum(report.items.map((i) => i.net)));
    expect(total((r) => r.discount)).toBe(report.sales.discountTotal);
    expect(total((r) => r.amount)).toBe(report.sales.itemsTotal);
    expect(total((r) => r.tax)).toBe(report.sales.taxTotal);
    expect(total((r) => r.quantity)).toBe(5);
  });

  it("orders rows by sales, then by staff id", () => {
    const rows = salesByStaff(
      [
        order("X", [
          takeaway("x1"),
          item("x2", "l1", 500, "zara"),
          item("x3", "l2", 500, "ali"),
          item("x4", "l3", 900, "mei"),
          close("x5"),
        ]),
      ],
      period,
    );
    expect(rows.map((r) => r.staffId)).toEqual(["mei", "ali", "zara"]);
  });

  it("refuses a period that isn't two dates in order", () => {
    expect(() => salesByStaff([], { from: "2026-11-02", to: "2026-11-01" })).toThrow(RangeError);
  });
});
