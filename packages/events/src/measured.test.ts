/** Lines sold by weight or length in events (ADR 0039). */
import { schemaVersionOf } from "@openkedai/core";
import { describe, expect, it } from "vitest";
import { createEventFactory } from "./create";
import { EventValidationError, parseEvent } from "./parse";
import { readEvent } from "./read";

const base = {
  id: "01JBQ5Z8X9K3M4N5P6Q7R8S9T0",
  schemaVersion: 2,
  tenantId: "t1",
  outletId: "kl1",
  deviceId: "dev-1",
  staffId: "staff-1",
  orderId: "o1",
  deviceSeq: 1,
  occurredAt: "2026-12-02T12:00:00+08:00",
};

const item = {
  lineId: "l1",
  productId: "p1",
  name: "Prawns",
  unitPrice: 1290,
  quantity: 346,
  unit: "kg",
  tare: 15,
  scaleLabel: { code: "2201234003463", embedded: "weight" },
  modifiers: [],
  tax: { code: "NT", kind: "not_taxable", rateBasisPoints: 0 },
  serviceCharge: false,
};
const weighed = { ...base, type: "order.item_added", payload: item };
const moved = {
  ...base,
  type: "order.items_moved_in",
  payload: { moveId: "m1", fromOrderId: "o0", lines: [{ ...item, fromLineId: "l0" }] },
};

const refusedBy = (read: (data: unknown) => unknown, data: unknown) => {
  try {
    read(data);
    return false;
  } catch (error) {
    if (error instanceof EventValidationError) return true;
    throw error;
  }
};

describe("weighed lines in events", () => {
  it("parse and read a weighed item and a moved weighed line", () => {
    expect(parseEvent(weighed).payload).toEqual(item);
    expect(readEvent(weighed).payload).toEqual(item);
    expect(parseEvent(moved).payload).toMatchObject({ lines: [{ unit: "kg", quantity: 346 }] });
    expect(readEvent(moved).payload).toMatchObject({ lines: [{ unit: "kg", tare: 15 }] });
  });

  it("keep a price label's estimate", () => {
    const label = { code: "2101234004456", embedded: "price", estimatedQuantity: 345 };
    const { unit: _, ...piece } = item;
    const priced = { ...weighed, payload: { ...piece, quantity: 1, scaleLabel: label } };
    expect(parseEvent(priced).payload).toMatchObject({ scaleLabel: label });
  });

  it.each([
    ["an unknown unit", { unit: "g" }],
    ["a tare of zero", { tare: 0 }],
    ["a tare of a fraction", { tare: 1.5 }],
    [
      "a label code not starting with 2",
      { scaleLabel: { code: "0401234567893", embedded: "price" } },
    ],
    ["a label code of 12 digits", { scaleLabel: { code: "220123400346", embedded: "weight" } }],
    ["an unknown label kind", { scaleLabel: { code: "2201234003463", embedded: "both" } }],
    [
      "an estimate of zero",
      { scaleLabel: { code: "2101234004456", embedded: "price", estimatedQuantity: 0 } },
    ],
    ["a quantity in a fraction of a gram", { quantity: 346.5 }],
  ])("refuse %s, written or read", (_, change) => {
    const bad = { ...weighed, payload: { ...item, ...change } };
    expect(refusedBy(parseEvent, bad)).toBe(true);
    expect(refusedBy(readEvent, bad)).toBe(true);
    const badMove = {
      ...moved,
      payload: { ...moved.payload, lines: [{ ...item, ...change, fromLineId: "l0" }] },
    };
    expect(refusedBy(readEvent, badMove)).toBe(true);
  });

  it("are written at schema version 2, and a version-1 item without a unit still reads", () => {
    expect(schemaVersionOf("order.item_added")).toBe(2);
    expect(schemaVersionOf("order.items_moved_in")).toBe(2);
    const create = createEventFactory({
      tenantId: "t1",
      outletId: "kl1",
      deviceId: "dev-1",
      nextDeviceSeq: () => 1,
    });
    const payload = parseEvent(weighed).payload as Parameters<typeof create<"order.item_added">>[1];
    const written = create("order.item_added", payload, { staffId: "staff-1", orderId: "o1" });
    expect(written).toMatchObject({ schemaVersion: 2, payload: { unit: "kg", quantity: 346 } });
    const { unit: _u, tare: _t, scaleLabel: _s, ...old } = item;
    const v1 = { ...weighed, schemaVersion: 1, payload: { ...old, quantity: 2 } };
    expect(readEvent(v1)).toMatchObject({ schemaVersion: 1, payload: { quantity: 2 } });
    expect(readEvent(v1).payload).not.toHaveProperty("unit");
  });
});
