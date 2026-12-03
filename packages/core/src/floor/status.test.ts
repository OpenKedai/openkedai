import { describe, expect, it } from "vitest";
import type { OrderEvent } from "../events";
import { sen } from "../money";
import { addItem, ev, open } from "../order/events.testkit";
import { replayOrder } from "../order/replay";
import type { Order } from "../order/types";
import { isOnTable, tableStates } from "./status";

const at = (time: string) => ({ occurredAt: `2026-10-28T${time}:00+08:00` });
function order(orderId: string, ...events: OrderEvent[]): Order {
  const replayed = replayOrder(events.map((event) => ({ ...event, orderId })));
  if (!replayed) throw new Error("not opened");
  return replayed;
}
const tables = [
  { id: "t1", name: "1" },
  { id: "t2", name: "2" },
  { id: "t3", name: "Patio 3" },
];
const paid = (orderId: string, tableId: string, time: string, ...more: OrderEvent[]) =>
  order(
    orderId,
    { ...open("a1", { tableId, tableNumber: tableId.slice(1) }), ...at("12:00") },
    addItem("a2", "l1", 1000),
    ev("a3", "order.payment_recorded", {
      paymentId: "p",
      method: "card",
      amount: sen(1166),
      rounding: sen(0),
    }),
    ev("a4", "order.closed", { receiptNumber: `K1-T1-${orderId}` }, at(time)),
    ...more,
  );

describe("tableStates", () => {
  it("shows each table free, ordering, bill printed or paid", () => {
    const seated = order(
      "o1",
      { ...open("b1", { tableId: "t1", tableNumber: "1" }), ...at("12:10") },
      addItem("b2", "l1", 1000),
    );
    const later = order("o2", {
      ...open("c1", { tableId: "t1", tableNumber: "1" }),
      ...at("12:20"),
    });
    const billed = order(
      "o3",
      { ...open("d1", { tableNumber: "patio 3" }), ...at("12:05") },
      addItem("d2", "l1", 500),
      ev("d3", "order.bill_printed", {}),
    );
    const states = tableStates(tables, [seated, later, billed], [paid("o4", "t2", "12:30")]);
    expect(
      states.map((state) => [state.table.name, state.status, state.since, state.total]),
    ).toEqual([
      ["1", "ordering", "2026-10-28T12:10:00+08:00", 1160],
      ["2", "paid", "2026-10-28T12:30:00+08:00", 1160],
      ["Patio 3", "billPrinted", "2026-10-28T12:05:00+08:00", 580],
    ]);
    expect(states[0]?.orders.map((entry) => entry.id)).toEqual(["o1", "o2"]);
  });

  it("frees a table once its latest paid order is marked free", () => {
    const freed = paid("o5", "t2", "13:00", ev("a5", "order.table_released", {}));
    const older = paid("o4", "t2", "12:30");
    expect(tableStates(tables, [], [freed, older]).map((state) => state.status)).toEqual([
      "free",
      "free",
      "free",
    ]);
  });

  it("matches an order with a typed table by name, and one with a table id only by id", () => {
    const typed = order("o6", open("e1", { tableNumber: " 1 " }));
    expect(isOnTable(typed, { id: "x", name: "1" })).toBe(true);
    expect(isOnTable(order("o7", open("f1")), { id: "x", name: "1" })).toBe(false);
    const moved = order("o8", open("g1", { tableId: "t9", tableNumber: "1" }));
    expect(isOnTable(moved, { id: "x", name: "1" })).toBe(false);
  });
});
