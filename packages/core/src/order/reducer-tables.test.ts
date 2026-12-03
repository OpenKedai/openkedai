import { describe, expect, it } from "vitest";
import type { OrderEvent, OrderSplit } from "../events";
import { sen } from "../money";
import { orderBill } from "./bill";
import { addItem, ev, itemPayload, open } from "./events.testkit";
import { replayOrder } from "./replay";
import type { Order } from "./types";

function run(...events: OrderEvent[]): Order {
  const order = replayOrder(events);
  if (!order) throw new Error("not opened");
  return order;
}

const equal: OrderSplit = { by: "equal", parts: [{ partId: "a" }, { partId: "b" }] };
const twoItems = [open("e01"), addItem("e02", "l1", 1290), addItem("e03", "l2", 320)];
const payA = (id: string, amount = 934) =>
  ev(id, "order.payment_recorded", {
    paymentId: `p-${id}`,
    method: "card",
    amount: sen(amount),
    rounding: sen(0),
    partId: "a",
  });
const reasons = (order: Order) => order.conflicts.map((conflict) => conflict.reason);

describe("splitting a bill", () => {
  it("sets, replaces and removes a split while nothing is paid", () => {
    const split = run(...twoItems, ev("e04", "order.split_set", { split: equal }));
    expect(split.split).toEqual({ ...equal, closed: {} });
    const removed = run(
      ...twoItems,
      ev("e04", "order.split_set", { split: equal }),
      ev("e05", "order.split_set", { split: null }),
    );
    expect(removed.split).toBeUndefined();
    expect(removed.conflicts).toEqual([]);
  });

  it("refuses a split that doesn't cover the bill exactly", () => {
    const missing: OrderSplit = {
      by: "items",
      parts: [
        { partId: "a", lines: [{ lineId: "l1", units: 1, of: 1 }] },
        { partId: "b", lines: [{ lineId: "l1", units: 0, of: 1 }] },
      ],
    };
    const bad = (split: OrderSplit) =>
      reasons(run(...twoItems, ev("e04", "order.split_set", { split })));
    expect(bad(missing)).toEqual(["Line l1 has a share that isn't a whole part of it"]);
    expect(
      bad({
        by: "items",
        parts: [
          { partId: "a", lines: [{ lineId: "l1", units: 1, of: 1 }] },
          { partId: "b", lines: [{ lineId: "l1", units: 1, of: 2 }] },
        ],
      }),
    ).toEqual(["Line l1 is shared in different ways"]);
    expect(
      bad({
        by: "items",
        parts: [
          { partId: "a", lines: [{ lineId: "l1", units: 1, of: 1 }] },
          { partId: "b", lines: [{ lineId: "nope", units: 1, of: 1 }] },
        ],
      }),
    ).toEqual(["Line nope isn't on the bill"]);
    expect(
      bad({
        by: "items",
        parts: [
          { partId: "a", lines: [{ lineId: "l1", units: 1, of: 1 }] },
          { partId: "b", lines: [] },
        ],
      }),
    ).toEqual(["Every part needs at least one item"]);
    expect(
      bad({
        by: "items",
        parts: [
          { partId: "a", lines: [{ lineId: "l1", units: 1, of: 1 }] },
          { partId: "b", lines: [{ lineId: "l1", units: 1, of: 1 }] },
        ],
      }),
    ).toEqual(["Line l1 isn't fully in the split"]);
    expect(bad({ by: "equal", parts: [{ partId: "a" }] })).toEqual(["A split has 2 to 20 parts"]);
    expect(bad({ by: "equal", parts: [{ partId: "a" }, { partId: "a" }] })).toEqual([
      "Each part needs its own id",
    ]);
    expect(
      bad({ by: "amount", parts: [{ partId: "a", amount: sen(1868) }, { partId: "b" }] }),
    ).toEqual(["The amounts must leave something for the last part"]);
    expect(bad({ by: "amount", parts: [{ partId: "a" }, { partId: "b" }] })).toEqual([
      "Every part but the last needs an amount",
    ]);
    expect(reasons(run(open("e01"), ev("e02", "order.split_set", { split: equal })))).toEqual([
      "There is nothing to split",
    ]);
  });

  it("undoes the split when the bill changes before anything is paid", () => {
    const changed = run(
      ...twoItems,
      ev("e04", "order.split_set", { split: equal }),
      addItem("e05", "l3", 500),
    );
    expect(changed.split).toBeUndefined();
    expect(changed.conflicts).toEqual([]);
    // A note or a seat doesn't change what anyone pays.
    const noted = run(
      ...twoItems,
      ev("e04", "order.split_set", { split: equal }),
      ev("e05", "order.item_changed", { lineId: "l1", note: "no ice", seat: 2 }),
    );
    expect(noted.split).toBeDefined();
  });

  it("keeps the bill as it is once a part is paid", () => {
    const paid = run(
      ...twoItems,
      ev("e04", "order.split_set", { split: equal }),
      payA("e05"),
      addItem("e06", "l3", 500),
      ev("e07", "order.item_voided", { lineId: "l1", reason: "Wrong" }),
      ev("e08", "order.split_set", { split: null }),
    );
    expect(paid.lines).toHaveLength(2);
    expect(paid.split).toBeDefined();
    expect(reasons(paid)).toEqual([
      "Part of this bill is paid, so it can't change",
      "Part of this bill is paid, so it can't change",
      "The bill has payments, so it can't be split now",
    ]);
  });

  it("takes payments for open parts only, and closes when every part is paid", () => {
    const order = run(
      ...twoItems,
      ev("e04", "order.split_set", { split: equal }),
      ev("e05", "order.payment_recorded", {
        paymentId: "p0",
        method: "card",
        amount: sen(100),
        rounding: sen(0),
      }),
      payA("e06"),
      ev("e07", "order.part_closed", { partId: "a", receiptNumber: "KL1-T1-0007", shiftId: "s1" }),
      payA("e08", 1),
      ev("e09", "order.part_closed", { partId: "a", receiptNumber: "KL1-T1-0007" }),
      ev("e10", "order.part_closed", { partId: "zz", receiptNumber: "KL1-T1-0007" }),
      ev("e10b", "order.payment_recorded", {
        paymentId: "p9",
        method: "card",
        amount: sen(1),
        rounding: sen(0),
        partId: "zz",
      }),
      ev("e11", "order.closed", { receiptNumber: "KL1-T1-0007" }),
    );
    expect(order.status).toBe("open");
    expect(order.split?.closed.a).toMatchObject({ receiptNumber: "KL1-T1-0007", shiftId: "s1" });
    expect(reasons(order)).toEqual([
      "A payment on a split bill must say which part it pays",
      "Part a is already paid",
      "Part a is already paid",
      "No part zz",
      "No part zz",
      "Parts of the bill are still to pay",
    ]);
    expect(
      reasons(
        run(...twoItems, { ...payA("e04"), payload: { ...payA("e04").payload } } as OrderEvent),
      ),
    ).toEqual(["The order isn't split"]);
    expect(
      reasons(
        run(...twoItems, ev("e04", "order.part_closed", { partId: "a", receiptNumber: "x" })),
      ),
    ).toEqual(["The order isn't split"]);
  });
});

describe("moving items and tables", () => {
  it("moves whole lines and some units out, and nothing more than is there", () => {
    const order = run(
      open("e01"),
      ev("e02", "order.item_added", { ...addItem("x", "l1", 300).payload, quantity: 3 } as never),
      addItem("e03", "l2", 500),
      ev("e04", "order.items_moved_out", {
        moveId: "m1",
        toOrderId: "o2",
        lines: [
          { lineId: "l1", quantity: 2 },
          { lineId: "l2", quantity: 1 },
        ],
      }),
      ev("e05", "order.items_moved_out", {
        moveId: "m2",
        toOrderId: "o2",
        lines: [{ lineId: "l1", quantity: 2 }],
      }),
      ev("e06", "order.item_changed", { lineId: "l2", quantity: 2 }),
    );
    expect(order.lines[0]).toMatchObject({ quantity: 1 });
    expect(order.lines[1]?.moved).toMatchObject({ toOrderId: "o2" });
    const some = run(
      ...twoItems,
      ev("e04", "order.items_moved_out", {
        moveId: "m1",
        toOrderId: "o2",
        lines: [{ lineId: "l2", quantity: 1 }],
      }),
      ev("e05", "order.items_moved_out", {
        moveId: "m2",
        toOrderId: "o2",
        lines: [{ lineId: "zz", quantity: 1 }],
      }),
    );
    expect(some.lines[0]?.moved).toBeUndefined();
    expect(some.lines[1]?.moved).toBeDefined();
    expect(reasons(some)).toEqual(["Line zz can't be moved"]);
    expect(orderBill(order).itemsTotal).toBe(300);
    expect(reasons(order)).toEqual(["Line l1 has only 1", "Line l2 moved to another order"]);
  });

  it("refuses to move items off an order with payments", () => {
    const order = run(
      ...twoItems,
      ev("e04", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(100),
        rounding: sen(0),
      }),
      ev("e05", "order.items_moved_out", {
        moveId: "m1",
        toOrderId: "o2",
        lines: [{ lineId: "l1", quantity: 1 }],
      }),
    );
    expect(reasons(order)).toEqual(["Items can't leave an order with payments"]);
  });

  it("brings lines in with their discount, seat and kitchen status", () => {
    const item = itemPayload("l9", 1290);
    const order = run(
      open("e01"),
      ev("e02", "order.items_moved_in", {
        moveId: "m1",
        fromOrderId: "o0",
        lines: [
          {
            ...item,
            lineId: "n1",
            fromLineId: "l9",
            seat: 2,
            note: "no ice",
            discount: { type: "percent", basisPoints: 1000 },
            sentToKitchen: true,
            priceEntered: true,
          },
        ],
      }),
      ev("e03", "order.items_moved_in", {
        moveId: "m2",
        fromOrderId: "o0",
        lines: [{ ...item, lineId: "n1", fromLineId: "l9" }],
      }),
    );
    expect(order.lines).toHaveLength(1);
    expect(order.lines[0]).toMatchObject({
      lineId: "n1",
      seat: 2,
      note: "no ice",
      discount: { type: "percent", basisPoints: 1000 },
      sentToKitchen: { by: "staff-1" },
      movedFrom: { orderId: "o0", lineId: "l9" },
      priceEntered: true,
    });
    expect(reasons(order)).toEqual(["Line n1 already exists"]);
  });

  it("moves an order to another table and records the printed bill", () => {
    const order = run(
      open("e01", { tableNumber: "5", tableId: "t5" }),
      ev("e02", "order.table_set", { tableId: "t8", tableNumber: "8" }),
      ev("e03", "order.bill_printed", {}),
    );
    expect(order).toMatchObject({ tableId: "t8", tableNumber: "8" });
    expect(order.billPrinted).toEqual({ at: "2026-10-27T12:00:00+08:00", by: "staff-1" });
    const cleared = run(
      open("e01", { tableNumber: "5", tableId: "t5" }),
      ev("e02", "order.table_set", {}),
    );
    expect(cleared.tableId).toBeUndefined();
    expect(cleared.tableNumber).toBeUndefined();
  });

  it("forgets the printed bill when the bill changes, so the table shows ordering again", () => {
    const printed = [open("e01"), addItem("e02", "l1", 1290), ev("e03", "order.bill_printed", {})];
    expect(run(...printed, addItem("e04", "l2", 320)).billPrinted).toBeUndefined();
    expect(
      run(...printed, ev("e04", "order.item_voided", { lineId: "l1", reason: "Wrong" }))
        .billPrinted,
    ).toBeUndefined();
    const moved = { ...itemPayload("m1", 250), fromLineId: "x1", sentToKitchen: true };
    expect(
      run(
        ...printed,
        ev("e04", "order.items_moved_in", { moveId: "mv1", fromOrderId: "o9", lines: [moved] }),
      ).billPrinted,
    ).toBeUndefined();
    // A note for the kitchen or a seat doesn't change what the guests pay.
    expect(
      run(...printed, ev("e04", "order.item_changed", { lineId: "l1", note: "No chilli" }))
        .billPrinted,
    ).toBeDefined();
    // Printing it again marks it printed again.
    expect(
      run(...printed, addItem("e04", "l2", 320), ev("e05", "order.bill_printed", {})).billPrinted,
    ).toBeDefined();
  });

  it("cancels an order with no items and no payments, and then accepts nothing", () => {
    const merged = run(
      open("e01"),
      addItem("e02", "l1", 500),
      ev("e03", "order.cancelled", { reason: "merged", mergedInto: "o2" }),
      ev("e04", "order.items_moved_out", {
        moveId: "m",
        toOrderId: "o2",
        lines: [{ lineId: "l1", quantity: 1 }],
      }),
      ev("e05", "order.cancelled", { reason: "merged", mergedInto: "o2" }),
      addItem("e06", "l2", 500),
    );
    expect(merged.status).toBe("cancelled");
    expect(merged.cancelled).toMatchObject({ reason: "merged", mergedInto: "o2" });
    expect(reasons(merged)).toEqual([
      "Only an order with no items can be cancelled",
      "The order is cancelled",
    ]);
    expect(reasons(run(open("e01"), ev("e02", "order.cancelled", { reason: " " })))).toEqual([
      "A cancellation needs a reason",
    ]);
    const paid = run(
      open("e01"),
      ev("e02", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(0),
        rounding: sen(0),
      }),
      ev("e03", "order.cancelled", { reason: "mistake" }),
    );
    expect(reasons(paid)).toEqual(["An order with payments can't be cancelled"]);
  });

  it("frees a paid order's table, and only a paid one", () => {
    const paid = run(
      open("e01"),
      addItem("e02", "l1", 500),
      ev("e03", "order.table_released", {}),
      ev("e04", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(583),
        rounding: sen(0),
      }),
      ev("e05", "order.closed", { receiptNumber: "KL1-T1-0001" }),
      ev("e06", "order.table_released", {}),
    );
    expect(paid.tableReleased).toBeDefined();
    expect(reasons(paid)).toEqual(["Only a paid order's table can be freed"]);
  });

  it("keeps seats on items, and 0 makes an item shared", () => {
    const order = run(
      open("e01"),
      ev("e02", "order.item_added", { ...itemPayload("l1", 500), seat: 3 }),
      ev("e03", "order.item_changed", { lineId: "l1", note: "spicy" }),
    );
    expect(order.lines[0]?.seat).toBe(3);
    const shared = run(
      open("e01"),
      ev("e02", "order.item_added", { ...itemPayload("l1", 500), seat: 3 }),
      ev("e03", "order.item_changed", { lineId: "l1", seat: 0 }),
    );
    expect(shared.lines[0]?.seat).toBeUndefined();
  });
});

describe("refunds by line", () => {
  const sold = [
    open("e01"),
    ev("e02", "order.item_added", { ...itemPayload("l1", 300), quantity: 2 }),
    addItem("e03", "l2", 500),
    ev("e04", "order.item_voided", { lineId: "l2", reason: "Wrong" }),
    ev("e05", "order.payment_recorded", {
      paymentId: "p1",
      method: "card",
      amount: sen(700),
      rounding: sen(0),
    }),
    ev("e06", "order.closed", { receiptNumber: "KL1-T1-0001" }),
  ];
  const refund = (id: string, lineId: string, quantity: number) =>
    ev(id, "order.refunded", {
      refundId: `r-${id}`,
      method: "card",
      amount: sen(100),
      reason: "Cold",
      lines: [{ lineId, quantity, net: sen(100), tax: sen(6), serviceCharge: sen(10) }],
    });

  it("never refunds more units of a line than were sold", () => {
    const order = run(
      ...sold,
      refund("e07", "l1", 1),
      refund("e08", "l1", 2),
      refund("e09", "l1", 1),
    );
    expect(order.refunds.map((entry) => entry.refundId)).toEqual(["r-e07", "r-e09"]);
    expect(reasons(order)).toEqual(["Line l1 can't be refunded more than 2 times"]);
  });

  it("refunds only lines that were sold", () => {
    const order = run(
      ...sold,
      refund("e06b", "l1", 1),
      refund("e07", "l2", 1),
      refund("e08", "zz", 1),
    );
    expect(reasons(order)).toEqual([
      "Line l2 wasn't sold on this order",
      "Line zz wasn't sold on this order",
    ]);
  });
});
