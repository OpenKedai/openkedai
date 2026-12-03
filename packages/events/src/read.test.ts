import { describe, expect, it } from "vitest";
import { MAX_EXTENSION_PAYLOAD_BYTES, parseAnyEvent } from "./extension";
import { EventValidationError } from "./parse";
import { readEvent } from "./read";

const base = {
  id: "01JBQ5Z8X9K3M4N5P6Q7R8S9T0",
  schemaVersion: 1,
  tenantId: "t1",
  outletId: "kl1",
  deviceId: "dev-1",
  staffId: "staff-1",
  deviceSeq: 1,
  occurredAt: "2026-10-27T12:00:00+08:00",
};

/** An item added by a newer release, with fields this one doesn't know at two depths. */
const newerItem = {
  ...base,
  type: "order.item_added",
  orderId: "o1",
  payload: {
    lineId: "l1",
    productId: "p1",
    name: "Nasi Lemak",
    unitPrice: 1290,
    quantity: 1,
    modifiers: [{ modifierId: "m1", name: "Telur mata", price: 150, quantity: 1, allergen: "egg" }],
    tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
    serviceCharge: true,
    course: "mains",
  },
};

function refused(data: unknown): boolean {
  try {
    readEvent(data);
    return false;
  } catch (error) {
    if (error instanceof EventValidationError) return true;
    throw error;
  }
}

describe("reading events from another version (ADR 0030)", () => {
  it("keeps payload fields it doesn't know, at any depth, and checks the ones it does", () => {
    const event = readEvent(newerItem);
    expect(event.payload).toEqual(newerItem.payload);
    // Strict parsing, for events a device writes itself, still refuses them.
    expect(() => parseAnyEvent(newerItem)).toThrow(EventValidationError);
    // What it knows is checked as before.
    expect(refused({ ...newerItem, payload: { ...newerItem.payload, unitPrice: "12.90" } })).toBe(
      true,
    );
    expect(refused({ ...newerItem, payload: { ...newerItem.payload, quantity: undefined } })).toBe(
      true,
    );
  });

  it("drops envelope fields it doesn't know, and checks the envelope it does", () => {
    const event = readEvent({ ...newerItem, route: "edge-2" });
    expect(event).not.toHaveProperty("route");
    expect(refused({ ...newerItem, id: "not-a-ulid" })).toBe(true);
    expect(refused({ ...newerItem, deviceSeq: 0 })).toBe(true);
    expect(refused({ ...newerItem, orderId: undefined })).toBe(true);
  });

  it("accepts a higher schema version", () => {
    expect(readEvent({ ...newerItem, schemaVersion: 2 }).schemaVersion).toBe(2);
  });

  it("reads a version-2 order.opened with the retail channel (ADR 0038)", () => {
    const opened = readEvent({
      ...base,
      schemaVersion: 2,
      type: "order.opened",
      orderId: "o1",
      payload: {
        channel: "retail",
        pricing: "inclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
    });
    expect(opened).toMatchObject({ schemaVersion: 2, payload: { channel: "retail" } });
  });

  it("keeps an event type it doesn't know, whole, if it is well formed", () => {
    const tip = {
      ...base,
      type: "order.tip_added",
      orderId: "o1",
      payload: { amount: 500, note: { by: "guest" } },
    };
    expect(readEvent(tip)).toEqual(tip);
    expect(readEvent({ ...tip, type: "loyalty.points_earned", orderId: undefined })).toMatchObject({
      type: "loyalty.points_earned",
    });
    // Its envelope is checked like any other.
    expect(refused({ ...tip, id: "x" })).toBe(true);
    expect(refused({ ...tip, occurredAt: "yesterday" })).toBe(true);
    // A type that isn't dotted lowercase words, a payload that isn't an object, or one too big.
    expect(refused({ ...tip, type: "Order.TipAdded" })).toBe(true);
    expect(refused({ ...tip, type: "tip" })).toBe(true);
    expect(refused({ ...tip, payload: [500] })).toBe(true);
    expect(refused({ ...tip, payload: { note: "x".repeat(MAX_EXTENSION_PAYLOAD_BYTES) } })).toBe(
      true,
    );
  });

  it("reads plugin events as before", () => {
    const ext = { ...base, type: "ext.loyalty.earned", payload: { points: 12 } };
    expect(readEvent(ext)).toEqual(ext);
    expect(refused({ ...ext, orderId: "o1" })).toBe(true);
  });
});
