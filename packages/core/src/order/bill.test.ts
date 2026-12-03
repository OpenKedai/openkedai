import { describe, expect, it } from "vitest";
import { sen } from "../money";
import { orderBalance, orderBill, orderLineAmount } from "./bill";
import { addItem, ev, open } from "./events.testkit";
import { replayOrder } from "./replay";
import type { Order } from "./types";

const v1 = (): Order => {
  const order = replayOrder([open("e01"), addItem("e02", "l1", 1290), addItem("e03", "l2", 320)]);
  if (!order) throw new Error("not opened");
  return order;
};

describe("orderBill", () => {
  it("totals the order's lines with its settings (V1)", () => {
    expect(orderBill(v1())).toMatchObject({
      subtotal: 1610,
      serviceCharge: 161,
      taxTotal: 97,
      total: 1868,
    });
  });

  it("leaves out voided lines and keeps discounts and modifiers", () => {
    const order = replayOrder([
      open("e01"),
      addItem("e02", "l1", 1290),
      addItem("e03", "l2", 320),
      addItem("e04", "l3", 250, "SR8"),
      ev("e05", "order.item_voided", { lineId: "l3", reason: "Out of stock" }),
      ev("e06", "order.item_changed", {
        lineId: "l2",
        modifiers: [{ modifierId: "m1", name: "Kurang manis", price: sen(0) }],
      }),
      ev("e07", "order.discount_applied", {
        target: { kind: "bill" },
        discount: { type: "percent", basisPoints: 1000 },
      }),
      ev("e08", "order.discount_applied", {
        target: { kind: "line", lineId: "l2" },
        discount: { type: "amount", amount: sen(0) },
      }),
    ]) as Order;
    // V6: 10% bill discount on V1.
    expect(orderBill(order)).toMatchObject({
      subtotal: 1449,
      serviceCharge: 145,
      taxTotal: 87,
      total: 1681,
    });
    expect(orderBill(order).taxes.map((tax) => tax.code)).toEqual(["SR6"]);
  });

  it("uses each line's tax snapshot, in order of first use", () => {
    const order = replayOrder([
      open("e01", { serviceChargeBasisPoints: 0 }),
      addItem("e02", "l1", 250, "SR8"),
      addItem("e03", "l2", 1000),
      addItem("e04", "l3", 50),
    ]) as Order;
    const taxes = orderBill(order).taxes.map(({ code, tax }) => ({ code, tax }));
    expect(taxes).toEqual([
      { code: "SR8", tax: 20 },
      { code: "SR6", tax: 63 },
    ]);
  });

  it("caps a fixed discount when voids shrink the bill", () => {
    const order = replayOrder([
      open("e01", { serviceChargeBasisPoints: 0 }),
      addItem("e02", "l1", 800, "NT"),
      addItem("e03", "l2", 500, "NT"),
      ev("e04", "order.discount_applied", {
        target: { kind: "bill" },
        discount: { type: "amount", amount: sen(1000) },
      }),
      ev("e05", "order.item_voided", { lineId: "l2", reason: "Wrong item" }),
    ]) as Order;
    expect(orderBill(order)).toMatchObject({ discountTotal: 800, total: 0 });
  });
});

describe("orderBalance", () => {
  it("is what remains after payments and their rounding", () => {
    const order = v1();
    expect(orderBalance(order)).toBe(1868);
    const paid = replayOrder([
      open("e01"),
      addItem("e02", "l1", 1290),
      addItem("e03", "l2", 320),
      ev("e04", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(1000),
        rounding: sen(0),
      }),
      ev("e05", "order.payment_recorded", {
        paymentId: "p2",
        method: "cash",
        amount: sen(870),
        rounding: sen(2),
      }),
    ]) as Order;
    expect(orderBalance(paid)).toBe(0);
  });
});

describe("orderLineAmount", () => {
  it("prices a line with its modifiers, voided or not", () => {
    const order = replayOrder([
      open("e01"),
      ev("e02", "order.item_added", {
        lineId: "l1",
        productId: "kopi",
        name: "Kopi",
        unitPrice: sen(220),
        quantity: 2,
        modifiers: [{ modifierId: "m1", name: "Extra shot", price: sen(80) }],
        tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
        serviceCharge: true,
      }),
      ev("e03", "order.item_voided", { lineId: "l1", reason: "Wrong table" }),
    ]);
    // biome-ignore lint/style/noNonNullAssertion: the line was just added
    expect(orderLineAmount(order!.lines[0]!)).toBe(600);
  });
});
