import { describe, expect, it } from "vitest";
import type { OrderEvent } from "../events";
import { sen } from "../money";
import { addItem, ev, open } from "./events.testkit";
import { replayOrder } from "./replay";
import type { Order } from "./types";

function run(...events: OrderEvent[]): Order {
  const order = replayOrder(events);
  if (!order) throw new Error("not opened");
  return order;
}

const sent = [
  open("e01"),
  addItem("e02", "l1", 1290),
  addItem("e03", "l2", 320),
  ev("e04", "order.sent_to_kitchen", { lineIds: ["l1", "l2"] }),
];
const bump = (id: string, lineIds: string[], stationId = "grill", at = "12:05") =>
  ev(
    id,
    "order.kitchen_bumped",
    { stationId, lineIds },
    { occurredAt: `2026-10-27T${at}:00+08:00`, staffId: "kds-1" },
  );
const recall = (id: string, lineIds: string[], stationId = "grill") =>
  ev(id, "order.kitchen_recalled", { stationId, lineIds });
const line = (order: Order, lineId: string) => order.lines.find((l) => l.lineId === lineId);

describe("kitchen bumps", () => {
  it("marks lines done at a station, each station on its own", () => {
    const order = run(...sent, bump("e05", ["l1"]), bump("e06", ["l1", "l2"], "drinks"));
    expect(line(order, "l1")?.bumped).toEqual({
      grill: { at: "2026-10-27T12:05:00+08:00", by: "kds-1" },
      drinks: { at: "2026-10-27T12:05:00+08:00", by: "kds-1" },
    });
    expect(line(order, "l2")?.bumped).toEqual({
      drinks: { at: "2026-10-27T12:05:00+08:00", by: "kds-1" },
    });
    expect(order.conflicts).toEqual([]);
  });

  it("keeps the first bump when two screens of a station bump the same line", () => {
    const order = run(...sent, bump("e05", ["l1"]), bump("e06", ["l1"], "grill", "12:09"));
    expect(line(order, "l1")?.bumped?.grill?.at).toBe("2026-10-27T12:05:00+08:00");
    expect(order.conflicts).toEqual([]);
  });

  it("brings lines back with a recall, and ignores a recall of lines not bumped", () => {
    const order = run(
      ...sent,
      bump("e05", ["l1", "l2"]),
      bump("e06", ["l1"], "drinks"),
      recall("e07", ["l1", "l2"]),
      recall("e08", ["l2"], "drinks"),
    );
    expect(line(order, "l1")?.bumped).toEqual({
      drinks: { at: "2026-10-27T12:05:00+08:00", by: "kds-1" },
    });
    expect(line(order, "l2")?.bumped).toBeUndefined();
    expect(order.conflicts).toEqual([]);
  });

  it("is accepted on paid, cancelled, voided and moved lines", () => {
    const paid = run(
      ...sent,
      ev("e05", "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(1785),
        rounding: sen(0),
      }),
      ev("e06", "order.closed", { receiptNumber: "K1-T1-0001" }),
      bump("e07", ["l1", "l2"]),
    );
    expect(paid.status).toBe("closed");
    expect(line(paid, "l2")?.bumped?.grill).toBeDefined();
    expect(paid.conflicts).toEqual([]);

    const cancelled = run(
      ...sent,
      ev("e05", "order.item_voided", { lineId: "l1", reason: "Wrong table" }),
      ev("e06", "order.items_moved_out", {
        moveId: "mv1",
        toOrderId: "o2",
        lines: [{ lineId: "l2", quantity: 1 }],
      }),
      ev("e07", "order.cancelled", { reason: "Merged", mergedInto: "o2" }),
      bump("e08", ["l1", "l2"]),
    );
    expect(cancelled.status).toBe("cancelled");
    expect(line(cancelled, "l1")?.bumped?.grill).toBeDefined();
    expect(line(cancelled, "l2")?.bumped?.grill).toBeDefined();
    expect(cancelled.conflicts).toEqual([]);
  });

  it("doesn't undo a split nobody has paid", () => {
    const order = run(
      ...sent,
      ev("e05", "order.split_set", {
        split: { by: "equal", parts: [{ partId: "a" }, { partId: "b" }] },
      }),
      bump("e06", ["l1"]),
    );
    expect(order.split?.parts).toHaveLength(2);
  });

  it("records a conflict for a line the order doesn't have", () => {
    const bumped = run(...sent, bump("e05", ["l1", "nope"]));
    expect(bumped.conflicts).toEqual([{ eventId: "e05", reason: "Line nope does not exist" }]);
    expect(line(bumped, "l1")?.bumped).toBeUndefined();
    const recalled = run(...sent, recall("e05", ["nope"]));
    expect(recalled.conflicts).toEqual([{ eventId: "e05", reason: "Line nope does not exist" }]);
  });
});
