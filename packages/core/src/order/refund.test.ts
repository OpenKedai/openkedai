import { describe, expect, it } from "vitest";
import type { OrderEvent } from "../events";
import { sen, sum } from "../money";
import { orderBill } from "./bill";
import { addItem, ev, itemPayload, open } from "./events.testkit";
import { refundableQuantities, refundLines, refundTaxes, refundTotal } from "./refund";
import { replayOrder } from "./replay";
import type { Order } from "./types";

function run(...events: OrderEvent[]): Order {
  const order = replayOrder(events);
  if (!order) throw new Error("not opened");
  return order;
}

/** V2-like: 3 × chicken rice 10.00 (SR6) and a canned drink 2.50 (SR8), 10% service charge. */
const sale = (...more: OrderEvent[]) =>
  run(
    open("e01"),
    ev("e02", "order.item_added", {
      ...itemPayload("rice", 1000),
      quantity: 3,
    }),
    addItem("e03", "can", 250, "SR8"),
    ev("e04", "order.payment_recorded", {
      paymentId: "p1",
      method: "card",
      amount: sen(3608),
      rounding: sen(0),
    }),
    ev("e05", "order.closed", { receiptNumber: "KL1-T1-0001" }),
    ...more,
  );

const refunded = (id: string, lines: ReturnType<typeof refundLines>, order: Order) =>
  ev(id, "order.refunded", {
    refundId: id,
    method: "card",
    amount: refundTotal(order, lines),
    reason: "Cold food",
    lines,
  });

describe("refundLines", () => {
  it("gives back a line's units with their tax and service charge", () => {
    const order = sale();
    const bill = orderBill(order);
    expect(bill.total).toBe(3775);
    const lines = refundLines(order, [{ lineId: "rice", quantity: 1 }]);
    // The rice line: 30.00, SST 1.80, service 3.00 (of the bill's 3.25); one unit is a third.
    expect(lines).toEqual([
      { lineId: "rice", quantity: 1, net: 1000, tax: 60, serviceCharge: 100 },
    ]);
    expect(refundTotal(order, lines)).toBe(1160);
    expect(refundTaxes(order, { lines })).toEqual([
      { code: "SR6", kind: "standard", rateBasisPoints: 600, taxableAmount: 1000, tax: 60 },
    ]);
  });

  it("makes repeated refunds of a line add up exactly to what was sold", () => {
    // 3 × 3.33 with 10% service charge: 9.99, SST 0.60, service 1.00 — none divide by 3.
    const events: OrderEvent[] = [
      open("e01"),
      ev("e02", "order.item_added", {
        ...itemPayload("rice", 333),
        quantity: 3,
      }),
      ev("e03", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(1159),
        rounding: sen(0),
      }),
      ev("e04", "order.closed", { receiptNumber: "KL1-T1-0002" }),
    ];
    const line = orderBill(run(...events)).lines[0];
    const all: ReturnType<typeof refundLines> = [];
    for (const id of ["r1", "r2", "r3"]) {
      const order = run(...events);
      const lines = refundLines(order, [{ lineId: "rice", quantity: 1 }]);
      all.push(...lines);
      events.push(refunded(id, lines, order));
    }
    expect(all.map((entry) => entry.tax)).toEqual([20, 20, 20]);
    // Each refund takes its units' share of what is left: 1/3 of 1.00, then 1/2 of 0.67.
    expect(all.map((entry) => entry.serviceCharge)).toEqual([33, 34, 33]);
    expect(sum(all.map((entry) => entry.net))).toBe(line?.net);
    expect(sum(all.map((entry) => entry.tax))).toBe(line?.tax);
    expect(sum(all.map((entry) => entry.serviceCharge))).toBe(line?.serviceCharge);
    const after = run(...events);
    expect(after.conflicts).toEqual([]);
    expect(refundableQuantities(after).get("rice")).toBe(0);
    expect(() => refundLines(after, [{ lineId: "rice", quantity: 1 }])).toThrow(RangeError);
  });

  it("refunds a whole tax-inclusive order to the sen", () => {
    const order = run(
      open("e01", { pricing: "inclusive", serviceChargeBasisPoints: 0 }),
      addItem("e02", "latte", 1060),
      addItem("e03", "can", 250, "SR8"),
      ev("e04", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(1310),
        rounding: sen(0),
      }),
      ev("e05", "order.closed", { receiptNumber: "KL1-T1-0003" }),
    );
    const lines = refundLines(order, [
      { lineId: "latte", quantity: 1 },
      { lineId: "can", quantity: 1 },
    ]);
    expect(refundTotal(order, lines)).toBe(1310);
    expect(
      refundTaxes(order, { lines }).map(({ code, taxableAmount, tax }) => ({
        code,
        taxableAmount,
        tax,
      })),
    ).toEqual(
      orderBill(order).taxes.map(({ code, taxableAmount, tax }) => ({ code, taxableAmount, tax })),
    );
  });

  it("leaves out refunds by amount only", () => {
    const order = sale(
      ev("e06", "order.refunded", {
        refundId: "r1",
        method: "cash",
        amount: sen(500),
        reason: "Goodwill",
      }),
    );
    expect(refundableQuantities(order).get("rice")).toBe(3);
    expect(refundLines(order, [{ lineId: "rice", quantity: 3 }])[0]?.net).toBe(3000);
    expect(refundTaxes(order, {})).toEqual([]);
  });

  it("refuses more units than are left, and skips zero quantities", () => {
    const order = sale();
    expect(() => refundLines(order, [{ lineId: "rice", quantity: 4 }])).toThrow(/Only 3/);
    expect(() => refundLines(order, [{ lineId: "nope", quantity: 1 }])).toThrow(RangeError);
    expect(refundLines(order, [{ lineId: "can", quantity: 0 }])).toEqual([]);
    expect([...refundableQuantities(order)]).toEqual([
      ["rice", 3],
      ["can", 1],
    ]);
  });
});
