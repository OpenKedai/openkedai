import { describe, expect, it } from "vitest";
import { sen } from "../money";
import {
  type AnyEvent,
  EVENT_TYPES,
  isExtensionEvent,
  isKnownEventType,
  isStockEvent,
  SCHEMA_VERSION,
  STOCK_EVENT_TYPES,
  schemaVersionOf,
} from "./types";

const base = {
  id: "01JBQ5Z8X9K3M4N5P6Q7R8S001",
  schemaVersion: 1,
  tenantId: "t1",
  outletId: "kl1",
  deviceId: "dev-1",
  staffId: "staff-1",
  deviceSeq: 1,
  occurredAt: "2026-10-27T12:00:00+08:00",
};

describe("isExtensionEvent", () => {
  it("tells plugin events from core events", () => {
    const extension: AnyEvent = {
      ...base,
      type: "ext.loyalty.points_awarded",
      payload: { orderId: "o1", points: 12 },
    };
    const core: AnyEvent = {
      ...base,
      type: "shift.closed",
      payload: { shiftId: "s1", countedCash: sen(0) },
    };
    expect(isExtensionEvent(extension)).toBe(true);
    expect(isExtensionEvent(core)).toBe(false);
  });
});

describe("isKnownEventType (ADR 0030)", () => {
  it("knows this release's core types, and nothing else", () => {
    for (const type of EVENT_TYPES) expect(isKnownEventType(type)).toBe(true);
    expect(isKnownEventType("order.tip_added")).toBe(false);
    expect(isKnownEventType("ext.loyalty.points_awarded")).toBe(false);
  });
});

describe("schemaVersionOf", () => {
  it("writes order.opened (ADR 0038), item_added and items_moved_in (ADR 0039) at 2, the rest at 1", () => {
    expect(schemaVersionOf("order.opened")).toBe(2);
    expect(schemaVersionOf("order.item_added")).toBe(2);
    expect(schemaVersionOf("order.items_moved_in")).toBe(2);
    expect(schemaVersionOf("order.item_changed")).toBe(1);
    expect(schemaVersionOf("ext.loyalty.points_awarded")).toBe(SCHEMA_VERSION);
  });
});

describe("stock events (ADR 0040)", () => {
  it("are known types, not order or shift events, written at version 1", () => {
    expect(STOCK_EVENT_TYPES).toEqual(["stock.received", "stock.adjusted", "stock.counted"]);
    for (const type of STOCK_EVENT_TYPES) {
      expect(isKnownEventType(type)).toBe(true);
      expect(schemaVersionOf(type)).toBe(1);
    }
    const received: AnyEvent = {
      ...base,
      type: "stock.received",
      payload: { movementId: "m1", lines: [{ productId: "p1", quantity: 1000 }] },
    };
    expect(isStockEvent(received)).toBe(true);
    expect(
      isStockEvent({
        ...base,
        type: "shift.closed",
        payload: { shiftId: "s", countedCash: sen(0) },
      }),
    ).toBe(false);
  });
});
