/** Lines sold by weight or length on an order (ADR 0039): the reducer, moves and refunds. */
import { describe, expect, it } from "vitest";
import type { EventPayloads, OrderEvent } from "../events";
import { schemaVersionOf } from "../events";
import { sen, sum } from "../money";
import { orderBill, orderLineAmount } from "./bill";
import { ev, itemPayload, open } from "./events.testkit";
import { refundableQuantities, refundLines, refundTotal } from "./refund";
import { replayOrder } from "./replay";
import type { Order } from "./types";

function run(...events: OrderEvent[]): Order {
  const order = replayOrder(events);
  if (!order) throw new Error("not opened");
  return order;
}

const reasons = (order: Order) => order.conflicts.map((conflict) => conflict.reason);

/** 0.850 kg of ikan siakap at RM68.00/kg (SR6). */
const fish = (overrides: Partial<EventPayloads["order.item_added"]> = {}) => ({
  ...itemPayload("fish", 6800),
  quantity: 850,
  unit: "kg" as const,
  ...overrides,
});

describe("adding a measured line", () => {
  it("keeps its unit, tare and scale label, and totals by weight", () => {
    const scaleLabel = { code: "2201234008505", embedded: "weight" as const };
    const order = run(open("e01"), ev("e02", "order.item_added", fish({ tare: 15, scaleLabel })));
    expect(order.lines[0]).toMatchObject({ quantity: 850, unit: "kg", tare: 15, scaleLabel });
    expect(orderLineAmount(order.lines[0] as Order["lines"][number])).toBe(5780);
    // 5780 + 10% service charge 578 + SST 6% on 5780 (347).
    expect(orderBill(order).total).toBe(6705);
  });

  it("refuses more than 1,000,000 thousandths on one line, added or changed", () => {
    const over = run(open("e01"), ev("e02", "order.item_added", fish({ quantity: 1_000_001 })));
    expect(over.lines).toEqual([]);
    expect(reasons(over)).toEqual(["A measured quantity is at most 1,000,000 thousandths"]);

    const changed = run(
      open("e01"),
      ev("e02", "order.item_added", fish()),
      ev("e03", "order.item_changed", { lineId: "fish", quantity: 1_000_001 }),
      ev("e04", "order.item_changed", { lineId: "fish", quantity: 1_000_000 }),
    );
    expect(changed.lines[0]?.quantity).toBe(1_000_000);
    expect(reasons(changed)).toEqual(["A measured quantity is at most 1,000,000 thousandths"]);
  });

  it("leaves pieces without a cap and without a unit, as before", () => {
    const order = run(
      open("e01"),
      ev("e02", "order.item_added", { ...itemPayload("kopi", 220), quantity: 1_000_001 }),
    );
    expect(order.lines[0]?.unit).toBeUndefined();
    expect(orderBill(order).itemsTotal).toBe(220_000_220);
  });

  it("reads a version-1 item as pieces, and writes new ones at version 2", () => {
    const old = run(
      open("e01"),
      ev("e02", "order.item_added", { ...itemPayload("l1", 1290), quantity: 3 }),
    );
    expect(old.lines[0]).not.toHaveProperty("unit");
    expect(orderBill(old).itemsTotal).toBe(3870);
    expect(schemaVersionOf("order.item_added")).toBe(2);
    expect(schemaVersionOf("order.items_moved_in")).toBe(2);
  });
});

describe("moving a measured line (the unit is money)", () => {
  const movedIn = (line: EventPayloads["order.items_moved_in"]["lines"][number]) =>
    ev(
      "e12",
      "order.items_moved_in",
      { moveId: "m1", fromOrderId: "o1", lines: [line] },
      {
        orderId: "o2",
      },
    );

  it("keeps the unit, tare and scale label on the other order, and so its price", () => {
    const scaleLabel = { code: "2201234008505", embedded: "weight" as const };
    const source = run(open("e01"), ev("e02", "order.item_added", fish({ tare: 15, scaleLabel })));
    const target = run(
      open("e11", {}),
      movedIn({ ...fish({ tare: 15, scaleLabel }), lineId: "n1", fromLineId: "fish" }),
    );
    expect(target.lines[0]).toMatchObject({ unit: "kg", quantity: 850, tare: 15, scaleLabel });
    expect(orderBill(target).total).toBe(orderBill(source).total);
    expect(orderBill(target).itemsTotal).toBe(5780);
    // Without its unit the same line would cost 850 × RM68.00.
    expect(orderBill(target).itemsTotal).not.toBe(6800 * 850);
  });

  it("moves part of a weight out, leaving the rest", () => {
    const order = run(
      open("e01"),
      ev("e02", "order.item_added", fish()),
      ev("e03", "order.items_moved_out", {
        moveId: "m1",
        toOrderId: "o2",
        lines: [{ lineId: "fish", quantity: 350 }],
      }),
    );
    expect(order.lines[0]).toMatchObject({ quantity: 500, unit: "kg" });
    expect(orderBill(order).itemsTotal).toBe(3400);
  });

  it("refuses a moved line over the cap", () => {
    const target = run(
      open("e11"),
      movedIn({ ...fish({ quantity: 1_000_001 }), lineId: "n1", fromLineId: "fish" }),
    );
    expect(target.lines).toEqual([]);
    expect(reasons(target)).toEqual(["A measured quantity is at most 1,000,000 thousandths"]);
  });
});

describe("refunding part of a weight", () => {
  /** 0.346 kg of prawns at RM12.90/kg (SR6) and a teh tarik, 10% service charge. */
  const sale = (...more: OrderEvent[]) =>
    run(
      open("e01"),
      ev("e02", "order.item_added", { ...itemPayload("prawns", 1290), quantity: 346, unit: "kg" }),
      ev("e03", "order.item_added", itemPayload("teh", 320)),
      ev("e04", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(889),
        rounding: sen(0),
      }),
      ev("e05", "order.closed", { receiptNumber: "KL1-T1-0001" }),
      ...more,
    );
  const refunded = (id: string, order: Order, quantity: number) => {
    const lines = refundLines(order, [{ lineId: "prawns", quantity }]);
    return ev(id, "order.refunded", {
      refundId: id,
      method: "card",
      amount: refundTotal(order, lines),
      reason: "Too small",
      lines,
    });
  };

  it("gives back 100, then 146, then 100 thousandths, adding up exactly to the line", () => {
    const first = sale();
    const bill = orderBill(first);
    expect(bill.total).toBe(889);
    const line = bill.lines.find((entry) => entry.id === "prawns");
    expect(line).toMatchObject({ amount: 446, net: 446, tax: 27, serviceCharge: 45 });

    const e1 = refunded("r1", first, 100);
    const second = sale(e1);
    const e2 = refunded("r2", second, 146);
    const third = sale(e1, e2);
    expect(refundableQuantities(third).get("prawns")).toBe(100);
    const e3 = refunded("r3", third, 100);
    const done = sale(e1, e2, e3);
    expect(reasons(done)).toEqual([]);

    const given = done.refunds.flatMap((refund) => refund.lines ?? []);
    expect(given.map((entry) => entry.quantity)).toEqual([100, 146, 100]);
    expect(sum(given.map((entry) => entry.net))).toBe(446);
    expect(sum(given.map((entry) => entry.tax))).toBe(27);
    expect(sum(given.map((entry) => entry.serviceCharge))).toBe(45);
    // A third of a 446 sen line, by weight: 100/346 of it, half up.
    expect(given[0]).toMatchObject({ net: 129, tax: 8, serviceCharge: 13 });
    expect(refundableQuantities(done).get("prawns")).toBe(0);
  });

  it("never gives back more than was weighed", () => {
    expect(() => refundLines(sale(), [{ lineId: "prawns", quantity: 347 }])).toThrow(
      "Only 346 of line prawns can be refunded",
    );
    const over = ev("r1", "order.refunded", {
      refundId: "r1",
      method: "card",
      amount: sen(1),
      reason: "Too small",
      lines: [{ lineId: "prawns", quantity: 347, net: sen(1), tax: sen(0), serviceCharge: sen(0) }],
    });
    expect(reasons(sale(over))).toEqual(["Line prawns can't be refunded more than 346 times"]);
  });
});
