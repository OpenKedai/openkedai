import { sen } from "@openkedai/core";
import { describe, expect, it } from "vitest";
import { createEventFactory, isoWithOffset } from "./create";
import { EventValidationError } from "./parse";

function factory() {
  let seq = 0;
  const create = createEventFactory({
    tenantId: "t1",
    outletId: "kl1",
    deviceId: "dev-1",
    nextDeviceSeq: () => ++seq,
    now: () => new Date("2026-10-27T04:00:00Z"),
  });
  return { create, seq: () => seq };
}

describe("createEventFactory", () => {
  it("stamps ids, sequence numbers and the device", () => {
    const { create } = factory();
    const opened = create(
      "order.opened",
      {
        channel: "takeaway",
        pricing: "exclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
      { staffId: "staff-1", orderId: "o1" },
    );
    const shift = create(
      "shift.opened",
      { shiftId: "s1", number: 1, openingFloat: sen(20000) },
      { staffId: "staff-1" },
    );

    expect(opened).toMatchObject({
      type: "order.opened",
      orderId: "o1",
      deviceId: "dev-1",
      deviceSeq: 1,
      // order.opened went to version 2 with the retail channel (ADR 0038).
      schemaVersion: 2,
    });
    expect(shift).toMatchObject({ deviceSeq: 2, schemaVersion: 1 });
    expect(shift).not.toHaveProperty("orderId");
    // Monotonic ULIDs sort in creation order even within the same millisecond.
    expect(opened.id < shift.id).toBe(true);
    expect(Date.parse(opened.occurredAt)).toBe(Date.parse("2026-10-27T04:00:00Z"));
  });

  it("rejects an invalid payload without using a sequence number", () => {
    const { create, seq } = factory();
    expect(() =>
      create("order.item_voided", { lineId: "l1", reason: "" }, { staffId: "s", orderId: "o1" }),
    ).toThrow(EventValidationError);
    expect(seq()).toBe(0);
  });

  it("uses the device clock by default", () => {
    const create = createEventFactory({
      tenantId: "t",
      outletId: "o",
      deviceId: "d",
      nextDeviceSeq: () => 1,
    });
    const before = Date.now();
    const event = create("shift.closed", { shiftId: "s1", countedCash: sen(0) }, { staffId: "s" });
    expect(Date.parse(event.occurredAt)).toBeGreaterThanOrEqual(before - 1);
  });
});

describe("isoWithOffset", () => {
  it("writes local time with the UTC offset", () => {
    const date = new Date("2026-10-27T04:00:00Z");
    const iso = isoWithOffset(date);
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
    expect(Date.parse(iso)).toBe(date.getTime());
    // The tests run in Asia/Kuala_Lumpur (see vitest.config.ts).
    expect(iso).toBe("2026-10-27T12:00:00.000+08:00");
  });
});
