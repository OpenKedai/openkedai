import { describe, expect, it } from "vitest";
import type { OrderEvent } from "../events";
import { sen } from "../money";
import { addItem, ev, open } from "./events.testkit";
import { applyEvent } from "./reducer";
import { replayOrder } from "./replay";

describe("replayOrder", () => {
  it("returns null without an opening event", () => {
    expect(replayOrder([])).toBeNull();
    expect(replayOrder([addItem("e02", "l1", 100)])).toBeNull();
  });

  it("orders events by id, opening first, and drops duplicates", () => {
    const events = [addItem("e03", "l2", 320), addItem("e02", "l1", 1290), open("e09")];
    const order = replayOrder([...events, events[0] as OrderEvent]);
    expect(order?.lines.map((line) => line.lineId)).toEqual(["l1", "l2"]);
    expect(order?.eventIds).toEqual(["e09", "e02", "e03"]);
  });

  it("applies the earliest opening event and keeps later ones as conflicts", () => {
    const order = replayOrder([
      open("e05", { tableNumber: "9" }),
      open("e01", { tableNumber: "1" }),
    ]);
    expect(order?.tableNumber).toBe("1");
    expect(order?.conflicts).toEqual([{ eventId: "e05", reason: "The order is already open" }]);
  });

  it("keeps each device's own order even when its clock went backwards", () => {
    const dev1 = { deviceId: "dev-1" };
    const dev2 = { deviceId: "dev-2" };
    const events = [
      { ...open("e10"), ...dev1, deviceSeq: 1 },
      { ...addItem("e11", "l1", 1290), ...dev1, deviceSeq: 2 },
      // dev-1's clock jumped back: its payment and close have smaller ids than its item.
      ev(
        "e03",
        "order.payment_recorded",
        { paymentId: "p1", method: "card", amount: sen(1290), rounding: sen(0) },
        { ...dev1, deviceSeq: 3 },
      ),
      ev("e04", "order.closed", { receiptNumber: "K1-T1-0001" }, { ...dev1, deviceSeq: 4 }),
      // A waiter's phone added an item before the close (by id) but after it in dev-1's order.
      { ...addItem("e12", "l2", 320), ...dev2, deviceSeq: 1 },
    ] as OrderEvent[];
    const order = replayOrder(events);
    expect(order?.status).toBe("closed");
    expect(order?.payments).toHaveLength(1);
    expect(order?.lines.map((line) => line.lineId)).toEqual(["l1"]);
    expect(order?.conflicts).toEqual([{ eventId: "e12", reason: "The order is closed" }]);
    expect(replayOrder([...events].reverse())).toEqual(order);
  });

  it("gives identical state for any event sequence, replayed twice or shuffled (property test)", () => {
    const random = mulberry32(42);
    for (let run = 0; run < 500; run++) {
      const events = randomEvents(random);
      const first = replayOrder(events);
      const second = replayOrder(events);
      const shuffled = replayOrder(shuffle([...events, ...events.slice(0, 3)], random));
      expect(second).toEqual(first);
      expect(shuffled).toEqual(first);
    }
  });
});

function randomEvents(random: () => number): OrderEvent[] {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const lineIds = ["l1", "l2", "l3", "l4"];
  const events: OrderEvent[] = [open("e000")];
  const count = 1 + Math.floor(random() * 25);
  for (let i = 1; i <= count; i++) {
    const id = `e${String(i).padStart(3, "0")}`;
    const lineId = pick(lineIds);
    events.push(
      pick([
        () => addItem(id, lineId, 1 + Math.floor(random() * 5000)),
        () => ev(id, "order.item_changed", { lineId, quantity: 1 + Math.floor(random() * 4) }),
        () => ev(id, "order.item_voided", { lineId, reason: pick(["", "Wrong item"]) }),
        () =>
          ev(id, "order.discount_applied", {
            target: pick([{ kind: "bill" as const }, { kind: "line" as const, lineId }]),
            discount: pick([null, { type: "percent" as const, basisPoints: 1000 }]),
          }),
        () => ev(id, "order.sent_to_kitchen", { lineIds: [lineId] }),
        () =>
          ev(id, "order.payment_recorded", {
            paymentId: pick(["p1", "p2"]),
            method: "card",
            amount: sen(500),
            rounding: sen(0),
          }),
        () => ev(id, "order.closed", { receiptNumber: "KL1-T1-0001" }),
      ])(),
    );
  }
  return events;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j] as T, items[i] as T];
  }
  return items;
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("events from a newer release (ADR 0030)", () => {
  it("skips event types it doesn't know", () => {
    const tip = {
      ...addItem("e03", "l2", 0),
      type: "order.tip_added",
      payload: { amount: 500 },
    } as unknown as OrderEvent;
    const without = replayOrder([open("e01"), addItem("e02", "l1", 1290)]);
    const withTip = replayOrder([open("e01"), addItem("e02", "l1", 1290), tip]);
    expect(withTip).toEqual(without);
    // Applied on its own, it changes nothing and isn't counted as applied.
    expect(applyEvent(without, tip)).toBe(without);
    expect(applyEvent(null, tip)).toBeNull();
  });
});
