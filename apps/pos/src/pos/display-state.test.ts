import { cashDue, type Order, orderBill, orderParts, sen } from "@openkedai/core";
import { saveProduct } from "@openkedai/db";
import { displayStateSchema } from "@openkedai/sync";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scopeOf } from "./context";
import { DISPLAY_MAX_LINES, type DisplayInput, displayStateFor, THANKS_MS } from "./display-state";
import { addItem, getOrder, openOrder, setBillDiscount, setLineDiscount, voidItem } from "./orders";
import { equalSplit, splitBill } from "./split";
import { type Shop, startShop } from "./till.testkit";

let shop: Shop;
beforeEach(async () => {
  shop = await startShop("restaurant");
});
afterEach(() => shop.close());

const NOW = Date.parse("2026-12-02T06:00:00Z");
const ctx = { cashIncrement: 5, now: NOW };
const none: DisplayInput = { order: null, payment: null, thanks: null, locked: false };

/** A dine-in order at table 12 with a note, a voided line and discounts. */
async function busyOrder(): Promise<Order> {
  const { products } = await shop.catalog();
  const [nasi, teh, extra] = products.filter((p) => p.price > 0);
  if (!nasi || !teh || !extra) throw new Error("sample menu too small");
  const staffId = shop.owner.id;
  const order = await openOrder(shop.ctx, staffId, { channel: "dine_in", tableNumber: "12" });
  await addItem(shop.ctx, staffId, order.id, {
    product: nasi,
    modifiers: [],
    quantity: 2,
    note: "no sambal for Encik Ali 012-3456789",
  });
  const withTeh = await addItem(shop.ctx, staffId, order.id, {
    product: teh,
    modifiers: [],
    quantity: 1,
  });
  const withExtra = await addItem(shop.ctx, staffId, order.id, {
    product: extra,
    modifiers: [],
    quantity: 1,
  });
  const [first, second, third] = withExtra.lines;
  if (!first || !second || !third || withTeh.lines.length !== 2) throw new Error("lines");
  await voidItem(shop.ctx, staffId, order.id, third.lineId, "Wrong item");
  await setLineDiscount(shop.ctx, staffId, order.id, second.lineId, {
    type: "amount",
    amount: sen(50),
  });
  await setBillDiscount(shop.ctx, staffId, order.id, { type: "percent", basisPoints: 1000 });
  return getOrder(shop.ctx, order.id);
}

describe("what the customer display shows", () => {
  it("is idle locked, without an order, or with no lines left", async () => {
    const order = await busyOrder();
    expect(displayStateFor({ ...none, order, locked: true }, ctx)).toEqual({ phase: "idle" });
    expect(displayStateFor(none, ctx)).toEqual({ phase: "idle" });
    const empty = await openOrder(shop.ctx, shop.owner.id, { channel: "takeaway" });
    expect(displayStateFor({ ...none, order: empty }, ctx)).toEqual({ phase: "idle" });
  });

  it("shows the order's lines and the bill's own totals, and nothing about people or tables", async () => {
    const order = await busyOrder();
    const state = displayStateFor({ ...none, order }, ctx);
    const bill = orderBill(order);
    expect(state.phase).toBe("order");
    expect(state.order).toMatchObject({
      subtotal: bill.itemsTotal,
      discountTotal: bill.discountTotal,
      total: bill.total,
      serviceCharge: { amount: bill.serviceCharge },
      pricesIncludeTax: order.pricing === "inclusive",
    });
    expect(state.order?.lines).toHaveLength(2);
    expect(state.order?.lines.map((line) => line.amount)).toEqual(
      bill.lines.map((line) => line.amount),
    );
    expect(state.order?.lines[1]?.discount).toBe(bill.lines[1]?.discount);
    expect(state.order?.taxes.map((tax) => tax.tax)).toEqual(bill.taxes.map((tax) => tax.tax));

    // Only the schema's fields, and none of the order's private details.
    const full = { ...state, session: "s", seq: 1 };
    expect(displayStateSchema.parse(full)).toEqual(full);
    const text = JSON.stringify(state);
    for (const secret of [shop.owner.id, shop.owner.name, "Encik Ali", "012-3456789", order.id]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/"(table|tableNumber|note|staff|staffId|fields|channel)"/);
  });

  it("shows a weighed line's weight with its unit, not thousandths", async () => {
    const staffId = shop.owner.id;
    const fish = await saveProduct(shop.ctx.db, scopeOf(shop.ctx), {
      categoryId: null,
      name: "Ikan siakap",
      price: 6800,
      taxCode: "SR6",
      unit: "kg",
    });
    const product = (await shop.catalog()).products.find((p) => p.id === fish);
    if (!product) throw new Error("no fish");
    const order = await openOrder(shop.ctx, staffId, { channel: "takeaway" });
    const next = await addItem(shop.ctx, staffId, order.id, {
      product,
      modifiers: [],
      quantity: 850,
    });
    const state = displayStateFor({ ...none, order: next }, ctx);
    expect(state.order?.lines[0]).toMatchObject({
      name: "Ikan siakap",
      quantity: 0.85,
      unit: "kg",
    });
    expect(state.order?.lines[0]?.amount).toBe(orderBill(next).lines[0]?.amount);
    expect(displayStateSchema.safeParse({ ...state, session: "s", seq: 1 }).success).toBe(true);
  });

  it("keeps the newest 300 lines and counts the rest", async () => {
    const order = await busyOrder();
    const [line] = order.lines;
    if (!line) throw new Error("no line");
    const many: Order = {
      ...order,
      billDiscount: undefined,
      lines: Array.from({ length: 305 }, (_, i) => ({ ...line, lineId: `l${i}`, note: "x" })),
    } as Order;
    const state = displayStateFor({ ...none, order: many }, ctx);
    expect(DISPLAY_MAX_LINES).toBe(300);
    expect(state.order?.lines).toHaveLength(300);
    expect(state.order?.lines[0]?.id).toBe("l5");
    expect(state.order?.moreLines).toBe(5);
    expect(state.order?.total).toBe(orderBill(many).total);
  });

  it("shows the cash due rounded, what was tendered and the change", async () => {
    const order = await busyOrder();
    const due = cashDue(orderBill(order).total, { increment: 5 }).due;
    const state = displayStateFor(
      { ...none, order, payment: { method: "cash", tendered: sen(10_000) } },
      ctx,
    );
    expect(state.phase).toBe("payment");
    expect(state.payment).toEqual({
      due,
      method: "cash",
      tendered: 10_000,
      change: 10_000 - due,
    });
    const short = displayStateFor(
      { ...none, order, payment: { method: "cash", tendered: sen(1) } },
      ctx,
    );
    expect(short.payment).toEqual({ due, method: "cash", tendered: 1 });
  });

  it("shows card and QR payments at the exact amount, with the QR asked for", async () => {
    const order = await busyOrder();
    const total = orderBill(order).total;
    const card = displayStateFor(
      { ...none, order, payment: { method: "card", tendered: sen(5000) } },
      ctx,
    );
    expect(card.payment).toEqual({ due: total, method: "card" });
    const qr = displayStateFor(
      { ...none, order, payment: { method: "qr", qr: { kind: "payment", data: "000201..." } } },
      ctx,
    );
    expect(qr.payment).toEqual({
      due: total,
      method: "qr",
      qr: { kind: "payment", data: "000201..." },
    });
    expect(displayStateFor({ ...none, order, payment: {} }, ctx).payment).toEqual({ due: total });
  });

  it("names a split bill's part and its own amount", async () => {
    const order = await busyOrder();
    const split = await splitBill(shop.ctx, shop.owner.id, order.id, equalSplit(3));
    const parts = orderParts(split);
    const second = parts[1];
    if (!second) throw new Error("no part");
    const state = displayStateFor(
      { ...none, order: split, payment: { partId: second.partId, method: "card" } },
      ctx,
    );
    expect(state.payment).toEqual({
      due: second.balance,
      method: "card",
      part: { number: 2, count: 3 },
    });
  });

  it("thanks for 15 seconds, also between parts, unless a new order opens", async () => {
    const opened = await busyOrder();
    // Opened before the thank-you, as a split bill's order is.
    const order = {
      ...opened,
      opened: { ...opened.opened, at: new Date(NOW - 60_000).toISOString() },
    };
    const thanks = { paid: sen(2000), change: sen(130), at: NOW - 1000 };
    expect(displayStateFor({ ...none, order, thanks }, ctx)).toEqual({
      phase: "thanks",
      thanks: { paid: 2000, change: 130 },
    });
    expect(displayStateFor({ ...none, thanks }, ctx).phase).toBe("thanks");
    expect(THANKS_MS).toBe(15_000);
    const later = { ...ctx, now: thanks.at + THANKS_MS };
    expect(displayStateFor({ ...none, thanks }, later)).toEqual({ phase: "idle" });
    const fresh = { ...order, opened: { ...order.opened, at: new Date(NOW).toISOString() } };
    expect(displayStateFor({ ...none, order: fresh, thanks }, ctx).phase).toBe("order");
  });
});
