/**
 * Weighing at the till (ADR 0039, M15b Part B): the proposed vectors W1 to W3 rung up through
 * the till's own functions, tare, the cap, a second scan never adding to a weighed line, a split,
 * a part-weight refund and a weighed line moving whole. Scale labels: `weighed-labels.test.ts`.
 */
import { cashDue, type Order, orderBill, orderParts, sen } from "@openkedai/core";
import vectors from "@openkedai/country-my/vectors.json";
import { updateOutlet } from "@openkedai/db";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { PosContext } from "./context";
import { MoveError, moveItems } from "./moves";
import {
  addItem,
  getOrder,
  openOrder,
  openOrderWithItem,
  pay,
  setBillDiscount,
  setLineDiscount,
} from "./orders";
import { refundOrder } from "./refunds";
import { addScannedProduct, lineToTopUp, RETAIL_OPENING } from "./retail-orders";
import { itemsSplit, splitBill } from "./split";
import {
  closeTill,
  piece,
  product,
  removeTills,
  startTill,
  weigh,
  weighed,
} from "./weighed-fixture";

let ctx: PosContext;
let ownerId: string;
afterEach(closeTill);
afterAll(removeTills);

async function start(kind: "retail" | "restaurant" = "retail") {
  ({ ctx, ownerId } = await startTill(kind));
}

const vector = (id: string) => {
  const found = vectors.bills.find((bill) => bill.id === id);
  if (!found) throw new Error(`no vector ${id}`);
  return found.expected;
};
const lineAmounts = (order: Order) =>
  orderBill(order).lines.map((line) => [line.amount, line.discount]);

describe("the weighed vectors rung up at the till", () => {
  it("W1: two items weighed on a shop's till, bread by the piece, paid in cash", async () => {
    await start();
    const prawns = await weighed("Prawns", 1290, "NT");
    const chicken = await weighed("Chicken", 998, "NT");
    const bread = await piece("Bread", 650, "NT");
    // Scanning or tapping a weighed item asks its weight.
    expect(await addScannedProduct(ctx, ownerId, null, prawns, RETAIL_OPENING, [])).toEqual({
      kind: "askWeight",
      product: prawns,
    });
    let order = await weigh(null, prawns, "0.346");
    order = await weigh(order, chicken, "0,25");
    order = await addItem(ctx, ownerId, order.id, { product: bread, modifiers: [], quantity: 2 });
    expect(order.lines.map((line) => [line.quantity, line.unit])).toEqual([
      [346, "kg"],
      [250, "kg"],
      [2, undefined],
    ]);
    const want = vector("W1");
    expect(lineAmounts(order).map(([amount]) => amount)).toEqual(
      Object.values(want.lineAmounts ?? {}),
    );
    const bill = orderBill(order);
    expect(bill).toMatchObject({ itemsTotal: want.itemsTotal, total: want.total, taxTotal: 0 });
    expect(cashDue(bill.total, { increment: 5 })).toMatchObject(want.cash);
    const paid = await pay(ctx, ownerId, order.id, { method: "cash", tendered: sen(2000) });
    expect(paid).toMatchObject({ closed: true, change: 2000 - want.cash.due });
    expect(paid.order.payments[0]?.rounding).toBe(want.cash.rounding);
  });

  it("W2: a fish weighed on a café's register, with service charge and SST 6%", async () => {
    await start("restaurant");
    const fish = await weighed("Ikan siakap", 6800, "SR6", { serviceCharge: true });
    const teh = await piece("Teh tarik", 320, "SR6", true);
    const opened = await openOrder(ctx, ownerId, { channel: "dine_in", tableNumber: "4" });
    await addItem(ctx, ownerId, opened.id, { product: fish, modifiers: [], quantity: 850 });
    const order = await addItem(ctx, ownerId, opened.id, {
      product: teh,
      modifiers: [],
      quantity: 2,
    });
    const want = vector("W2");
    expect(orderBill(order)).toMatchObject({
      itemsTotal: want.itemsTotal,
      serviceCharge: want.serviceCharge,
      taxTotal: want.taxTotal,
      total: want.total,
    });
    expect(cashDue(orderBill(order).total, { increment: 5 })).toMatchObject(want.cash);
  });

  it("W3: a line discount on a weighed line and a bill discount, SST 8%", async () => {
    await start("restaurant");
    await updateOutlet(ctx.db, ctx.outletId, { serviceChargeBasisPoints: 0 });
    const beef = await weighed("Beef", 2590, "SR8");
    const prawns = await weighed("Prawns", 1290, "SR8");
    let order = await openOrder(ctx, ownerId, { channel: "takeaway" });
    order = await addItem(ctx, ownerId, order.id, { product: beef, modifiers: [], quantity: 1235 });
    order = await addItem(ctx, ownerId, order.id, {
      product: prawns,
      modifiers: [],
      quantity: 346,
    });
    const [l1] = order.lines;
    await setLineDiscount(ctx, ownerId, order.id, l1?.lineId ?? "", {
      type: "percent",
      basisPoints: 1000,
    });
    order = await setBillDiscount(ctx, ownerId, order.id, { type: "amount", amount: sen(500) });
    const want = vector("W3");
    expect(lineAmounts(order)).toEqual([
      [want.lineAmounts?.l1, want.lineDiscounts?.l1],
      [want.lineAmounts?.l2, want.lineDiscounts?.l2],
    ]);
    expect(orderBill(order)).toMatchObject({
      discountTotal: want.discountTotal,
      subtotal: want.subtotal,
      taxTotal: want.taxTotal,
      total: want.total,
    });
  });
});

describe("weighing", () => {
  it("records the tare taken off, and refuses a weight past the cap before opening an order", async () => {
    await start();
    const prawns = await weighed("Prawns", 1290, "NT", { tare: 15 });
    const order = await weigh(null, prawns, "0.361", true);
    expect(order.lines[0]).toMatchObject({ quantity: 346, unit: "kg", tare: 15 });
    expect(orderBill(order).total).toBe(446);

    const before = (await ctx.events.openOrderIds()).length;
    await expect(
      openOrderWithItem(ctx, ownerId, RETAIL_OPENING, {
        product: prawns,
        modifiers: [],
        quantity: 1_000_001,
      }),
    ).rejects.toThrow(RangeError);
    expect((await ctx.events.openOrderIds()).length).toBe(before);
  });

  it("never adds a second scan to a weighed line", async () => {
    await start();
    const bananas = await product("Bananas");
    const order = await weigh(null, bananas, "1.2");
    expect(lineToTopUp(order, bananas)).toBeUndefined();
    expect(await addScannedProduct(ctx, ownerId, order, bananas, RETAIL_OPENING, [])).toMatchObject(
      { kind: "askWeight" },
    );
  });
});

describe("what follows a weighed line", () => {
  async function sale() {
    await start();
    const prawns = await weighed("Prawns", 1290, "NT");
    let order = await weigh(null, prawns, "0.346");
    order = await addItem(ctx, ownerId, order.id, {
      product: await piece("Bread", 650, "NT"),
      modifiers: [],
      quantity: 2,
    });
    return order;
  }

  it("refunds part of a weight, then the rest, adding up to the line", async () => {
    const order = await sale();
    await pay(ctx, ownerId, order.id, { method: "card" });
    const [prawns] = order.lines;
    const lineId = prawns?.lineId ?? "";
    const first = await refundOrder(ctx, ownerId, order.id, {
      lines: [{ lineId, quantity: 100 }],
      method: "card",
      reason: "Too many",
    });
    // 100 of 346 g of RM4.46: 128.9 → 129 sen.
    expect(first.refunds.at(-1)?.amount).toBe(129);
    await expect(
      refundOrder(ctx, ownerId, order.id, {
        lines: [{ lineId, quantity: 247 }],
        method: "card",
        reason: "Too many",
      }),
    ).rejects.toThrow();
    const rest = await refundOrder(ctx, ownerId, order.id, {
      lines: [{ lineId, quantity: 246 }],
      method: "card",
      reason: "Spoilt",
    });
    const refunded = rest.refunds.reduce((sum, refund) => sum + refund.amount, 0);
    expect(refunded).toBe(446);
  });

  it("splits by items with the weighed line as one unit, taken whole or shared", async () => {
    const order = await sale();
    const [prawns, bread] = order.lines;
    const shared = itemsSplit(
      order,
      new Map<string, number[] | "shared">([
        [prawns?.lineId ?? "", "shared"],
        [bread?.lineId ?? "", [0, 1]],
      ]),
      2,
    );
    const parts = orderParts(await splitBill(ctx, ownerId, order.id, shared));
    expect(parts.map((part) => part.total)).toEqual([873, 873]);
    expect(parts.reduce((sum, part) => sum + part.total, 0)).toBe(1746);
  });

  it("moves a weighed line whole, keeping its price, and refuses part of it", async () => {
    const order = await sale();
    const to = await openOrder(ctx, ownerId, RETAIL_OPENING);
    const lineId = order.lines[0]?.lineId ?? "";
    await expect(
      moveItems(ctx, ownerId, order.id, to.id, [{ lineId, quantity: 100 }]),
    ).rejects.toThrow(MoveError);
    const moved = await moveItems(ctx, ownerId, order.id, to.id, [{ lineId, quantity: 346 }]);
    expect(moved.to.lines[0]).toMatchObject({ quantity: 346, unit: "kg", unitPrice: 1290 });
    expect(orderBill(moved.to).total).toBe(446);
    expect(orderBill(await getOrder(ctx, order.id)).total).toBe(1300);
  });
});
