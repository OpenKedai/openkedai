import { describe, expect, it } from "vitest";
import { deepFreeze } from "../order/events.testkit";
import { cashIn, cashOut, closeShift, openShift, sev } from "./events.testkit";
import { applyShiftEvent, replayShift } from "./reducer";

describe("applyShiftEvent", () => {
  it("opens a shift with its float and number", () => {
    expect(applyShiftEvent(null, openShift("e01", 20000, 7))).toEqual({
      id: "s1",
      tenantId: "t1",
      outletId: "kl1",
      deviceId: "dev-1",
      number: 7,
      status: "open",
      openingFloat: 20000,
      opened: { at: "2026-10-27T08:00:00+08:00", by: "staff-1" },
      movements: [],
      conflicts: [],
      eventIds: ["e01"],
    });
  });

  it("ignores events for a shift that was never opened", () => {
    expect(applyShiftEvent(null, cashIn("e02", 500))).toBeNull();
  });

  it("records cash in and out, then closes with the counted cash", () => {
    const shift = replayShift([
      openShift("e01"),
      cashIn("e02", 5000),
      cashOut("e03", 1250),
      closeShift("e04", 23750),
    ]);
    expect(shift?.movements).toEqual([
      {
        eventId: "e02",
        direction: "in",
        amount: 5000,
        reason: "Top up float",
        at: "2026-10-27T08:00:00+08:00",
        by: "staff-1",
      },
      {
        eventId: "e03",
        direction: "out",
        amount: 1250,
        reason: "Ice delivery",
        at: "2026-10-27T08:00:00+08:00",
        by: "staff-1",
      },
    ]);
    expect(shift?.status).toBe("closed");
    expect(shift?.closed).toEqual({
      at: "2026-10-27T08:00:00+08:00",
      by: "staff-1",
      countedCash: 23750,
    });
  });

  it("is pure and idempotent", () => {
    const opened = deepFreeze(applyShiftEvent(null, openShift("e01")));
    const moved = applyShiftEvent(opened, cashIn("e02", 500));
    expect(opened?.movements).toEqual([]);
    expect(applyShiftEvent(moved, cashIn("e02", 500))).toBe(moved);
  });

  it("records conflicts instead of failing", () => {
    const shift = replayShift([
      openShift("e01"),
      openShift("e02"),
      sev("e03", "shift.cash_movement", {
        shiftId: "s2",
        direction: "in",
        amount: 100 as never,
        reason: "Wrong shift",
      }),
      cashOut("e04", 0),
      cashOut("e05", 100, "  "),
      closeShift("e06", 20000),
      cashIn("e07", 100),
      closeShift("e08", 20000),
    ]);
    expect(shift?.conflicts).toEqual([
      { eventId: "e02", reason: "The shift is already open" },
      { eventId: "e03", reason: "The event belongs to shift s2" },
      { eventId: "e04", reason: "A cash movement needs an amount" },
      { eventId: "e05", reason: "A cash movement needs a reason" },
      { eventId: "e07", reason: "The shift is closed" },
      { eventId: "e08", reason: "The shift is closed" },
    ]);
    expect(shift?.movements).toEqual([]);
    expect(shift?.closed?.countedCash).toBe(20000);
    expect(shift?.eventIds).toHaveLength(8);
  });
});

describe("replayShift", () => {
  it("applies the opening first and keeps each device's order", () => {
    const events = [
      // The device clock jumped back: ids no longer follow deviceSeq.
      closeShift("e00", 20500),
      cashIn("e09", 500),
      openShift("e05"),
    ];
    events[0] = { ...events[0], deviceSeq: 3 } as (typeof events)[number];
    events[1] = { ...events[1], deviceSeq: 2 } as (typeof events)[number];
    const shift = replayShift([...events, cashIn("e09", 500)]);
    expect(shift?.conflicts).toEqual([]);
    expect(shift?.movements).toHaveLength(1);
    expect(shift?.status).toBe("closed");
  });

  it("returns null without an opening event", () => {
    expect(replayShift([cashIn("e01", 100)])).toBeNull();
  });
});

describe("shift events from a newer release (ADR 0030)", () => {
  it("skips event types it doesn't know", () => {
    const pooled = {
      ...cashIn("e03", 100),
      type: "shift.tips_pooled",
      payload: { shiftId: "s1", amount: 900 },
    } as unknown as Parameters<typeof applyShiftEvent>[1];
    const without = replayShift([openShift("e01"), cashIn("e02", 5000)]);
    expect(replayShift([openShift("e01"), cashIn("e02", 5000), pooled])).toEqual(without);
    expect(applyShiftEvent(without, pooled)).toBe(without);
  });
});
