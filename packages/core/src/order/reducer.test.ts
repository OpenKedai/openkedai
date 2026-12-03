import { describe, expect, it } from "vitest";
import type { OrderEvent } from "../events";
import { sen } from "../money";
import { addItem, deepFreeze, ev, open } from "./events.testkit";
import { applyEvent } from "./reducer";
import { CUSTOM_PRODUCT_ID, isCustomLine, type Order, type OrderLine } from "./types";

function run(...events: OrderEvent[]): Order {
  let order: Order | null = null;
  for (const event of events) order = applyEvent(order, event);
  if (!order) throw new Error("order was not opened");
  return order;
}

describe("applyEvent", () => {
  it("opens an order with its settings", () => {
    const order = run(open("e01", { tableNumber: "12" }));
    expect(order).toMatchObject({
      id: "o1",
      status: "open",
      channel: "dine_in",
      tableNumber: "12",
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
      serviceChargeBase: "before_tax",
      opened: { at: "2026-10-27T12:00:00+08:00", by: "staff-1", deviceId: "dev-1" },
      lines: [],
      conflicts: [],
      eventIds: ["e01"],
    });
  });

  it("ignores events for an order that was never opened", () => {
    expect(applyEvent(null, addItem("e02", "l1", 1290))).toBeNull();
  });

  it("adds, changes and voids items", () => {
    const order = run(
      open("e01"),
      addItem("e02", "l1", 1290),
      addItem("e03", "l2", 320),
      ev("e04", "order.item_changed", { lineId: "l1", quantity: 2, note: "less spicy" }),
      ev("e06", "order.item_added", {
        lineId: "l3",
        productId: "kopi",
        name: "Kopi",
        unitPrice: sen(220),
        quantity: 1,
        modifiers: [],
        tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
        serviceCharge: true,
        note: "kurang manis",
      }),
      ev("e05", "order.item_voided", { lineId: "l2", reason: "Customer changed mind" }),
    );
    expect(order.lines[0]).toMatchObject({ lineId: "l1", quantity: 2, note: "less spicy" });
    expect(order.lines[2]).toMatchObject({ lineId: "l3", note: "kurang manis" });
    expect(order.lines[1]?.voided).toEqual({
      at: "2026-10-27T12:00:00+08:00",
      by: "staff-1",
      reason: "Customer changed mind",
    });
  });

  it("keeps a price entered at the till on the line, and a retail channel (ADR 0038)", () => {
    const order = run(
      open("e01", { channel: "retail", serviceChargeBasisPoints: 0 }),
      ev("e02", "order.item_added", {
        lineId: "l1",
        productId: CUSTOM_PRODUCT_ID,
        name: "Custom amount",
        unitPrice: sen(1000),
        quantity: 1,
        modifiers: [],
        tax: { code: "NT", kind: "not_taxable", rateBasisPoints: 0 },
        serviceCharge: false,
        priceEntered: true,
      }),
      addItem("e03", "l2", 450, "NT"),
    );
    expect(order.channel).toBe("retail");
    expect(order.lines[0]).toMatchObject({ unitPrice: 1000, priceEntered: true });
    expect(isCustomLine(order.lines[0] as OrderLine)).toBe(true);
    expect(order.lines[1]?.priceEntered).toBeUndefined();
    expect(isCustomLine(order.lines[1] as OrderLine)).toBe(false);
  });

  it("requires a reason to void", () => {
    const order = run(
      open("e01"),
      addItem("e02", "l1", 1290),
      ev("e03", "order.item_voided", { lineId: "l1", reason: "  " }),
    );
    expect(order.lines[0]?.voided).toBeUndefined();
    expect(order.conflicts).toEqual([{ eventId: "e03", reason: "A void needs a reason" }]);
  });

  it("applies and removes discounts", () => {
    const discounted = run(
      open("e01"),
      addItem("e02", "l1", 1290),
      ev("e03", "order.discount_applied", {
        target: { kind: "bill" },
        discount: { type: "percent", basisPoints: 1000 },
      }),
      ev("e04", "order.discount_applied", {
        target: { kind: "line", lineId: "l1" },
        discount: { type: "amount", amount: sen(100) },
      }),
    );
    expect(discounted.billDiscount).toEqual({ type: "percent", basisPoints: 1000 });
    expect(discounted.lines[0]?.discount).toEqual({ type: "amount", amount: 100 });

    const removed = applyEvent(
      applyEvent(
        discounted,
        ev("e05", "order.discount_applied", { target: { kind: "bill" }, discount: null }),
      ),
      ev("e06", "order.discount_applied", {
        target: { kind: "line", lineId: "l1" },
        discount: null,
      }),
    );
    expect(removed?.billDiscount).toBeUndefined();
    expect(removed?.lines[0]?.discount).toBeUndefined();
  });

  it("changes service charge and records kitchen tickets", () => {
    const order = run(
      open("e01"),
      addItem("e02", "l1", 1290),
      addItem("e03", "l2", 320),
      ev("e04", "order.service_charge_set", { basisPoints: 0 }),
      ev("e05", "order.service_charge_set", { basisPoints: 500, base: "after_tax" }),
      ev("e06", "order.sent_to_kitchen", { lineIds: ["l1"] }),
    );
    expect(order.serviceChargeBasisPoints).toBe(500);
    expect(order.serviceChargeBase).toBe("after_tax");
    expect(order.lines[0]?.sentToKitchen).toEqual({
      at: "2026-10-27T12:00:00+08:00",
      by: "staff-1",
    });
    expect(order.lines[1]?.sentToKitchen).toBeUndefined();
  });

  it("records payments, closes, then accepts only refunds", () => {
    const order = run(
      open("e01"),
      addItem("e02", "l1", 1290),
      ev("e03", "order.payment_recorded", {
        paymentId: "p1",
        method: "cash",
        amount: sen(1370),
        rounding: sen(2),
        tendered: sen(2000),
        change: sen(630),
      }),
      ev("e04", "order.closed", { receiptNumber: "KL1-T2-0042" }),
      addItem("e05", "l2", 320),
      ev("e06", "order.refunded", {
        refundId: "r1",
        method: "cash",
        amount: sen(1370),
        reason: "Cold food",
      }),
    );
    expect(order.status).toBe("closed");
    expect(order.closed).toMatchObject({ receiptNumber: "KL1-T2-0042" });
    expect(order.payments).toHaveLength(1);
    expect(order.refunds).toHaveLength(1);
    expect(order.lines).toHaveLength(1);
    expect(order.conflicts).toEqual([{ eventId: "e05", reason: "The order is closed" }]);
  });

  it("keeps the shift an order closed in", () => {
    const order = run(
      open("e01"),
      ev("e02", "order.closed", { receiptNumber: "KL1-T2-0043", shiftId: "s1" }),
    );
    expect(order.closed).toEqual({
      at: "2026-10-27T12:00:00+08:00",
      by: "staff-1",
      receiptNumber: "KL1-T2-0043",
      shiftId: "s1",
    });
  });

  it("ignores an event it has already applied", () => {
    const once = run(open("e01"), addItem("e02", "l1", 1290));
    expect(applyEvent(once, addItem("e02", "l1", 1290))).toBe(once);
  });

  it("records conflicts instead of failing", () => {
    const order = run(
      open("e01"),
      open("e02"),
      addItem("e03", "l1", 1290),
      addItem("e04", "l1", 999),
      ev("e05", "order.item_changed", { lineId: "nope", quantity: 2 }),
      ev("e06", "order.item_voided", { lineId: "l1", reason: "Wrong item" }),
      ev("e07", "order.item_voided", { lineId: "l1", reason: "Again" }),
      ev("e08", "order.item_changed", { lineId: "l1", quantity: 3 }),
      ev("e09", "order.discount_applied", {
        target: { kind: "line", lineId: "nope" },
        discount: null,
      }),
      ev("e10", "order.sent_to_kitchen", { lineIds: ["nope"] }),
      ev("e11", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(100),
        rounding: sen(0),
      }),
      ev("e12", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(100),
        rounding: sen(0),
      }),
      ev("e13", "order.refunded", { refundId: "r1", method: "card", amount: sen(1), reason: "x" }),
    );
    expect(order.conflicts.map((conflict) => conflict.reason)).toEqual([
      "The order is already open",
      "Line l1 already exists",
      "Line nope does not exist",
      "Line l1 is already voided",
      "Line l1 is voided",
      "Line nope does not exist",
      "Line nope does not exist",
      "Payment p1 is already recorded",
      "Only a closed order can be refunded",
    ]);
    expect(order.eventIds).toHaveLength(13);
  });

  it("never changes the order it was given", () => {
    const order = deepFreeze(run(open("e01"), addItem("e02", "l1", 1290)));
    expect(() =>
      applyEvent(order, ev("e03", "order.item_changed", { lineId: "l1", quantity: 5 })),
    ).not.toThrow();
    expect(order.lines[0]?.quantity).toBe(1);
  });
});
