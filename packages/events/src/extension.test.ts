import { sen } from "@openkedai/core";
import { describe, expect, it } from "vitest";
import { createEventFactory } from "./create";
import {
  createExtensionEventFactory,
  extensionEventType,
  isPluginId,
  MAX_EXTENSION_PAYLOAD_BYTES,
  parseAnyEvent,
  pluginIdOf,
} from "./extension";
import { EventValidationError } from "./parse";

const at = new Date("2026-10-27T04:00:00Z");

function factory() {
  let seq = 0;
  return createExtensionEventFactory({
    tenantId: "t1",
    outletId: "kl1",
    deviceId: "plugin:loyalty",
    nextDeviceSeq: () => ++seq,
    now: () => at,
  });
}

describe("plugin ids and extension types", () => {
  it("accepts short lowercase ids with single hyphens", () => {
    for (const id of ["loyalty", "acme-accounting", "a1", "x".repeat(40)]) {
      expect(isPluginId(id), id).toBe(true);
    }
    for (const id of [
      "a",
      "Loyalty",
      "acme.accounting",
      "-acme",
      "acme-",
      "a--b",
      "x".repeat(41),
    ]) {
      expect(isPluginId(id), id).toBe(false);
    }
  });

  it("builds and splits ext.<plugin>.<name>", () => {
    expect(extensionEventType("loyalty", "points_awarded")).toBe("ext.loyalty.points_awarded");
    expect(extensionEventType("loyalty", "points.expired")).toBe("ext.loyalty.points.expired");
    expect(pluginIdOf("ext.loyalty.points.expired")).toBe("loyalty");
    expect(pluginIdOf("order.closed")).toBeUndefined();
    expect(() => extensionEventType("Loyalty", "x")).toThrow(/plugin id/);
    expect(() => extensionEventType("loyalty", "Points")).toThrow(/event name/);
    expect(() => extensionEventType("loyalty", "a".repeat(61))).toThrow(/event name/);
  });
});

describe("extension events", () => {
  it("are created with a ULID, the writer's sequence and no order", () => {
    const create = factory();
    const first = create(
      "ext.loyalty.points_awarded",
      { orderId: "o1", points: 12 },
      {
        staffId: "plugin:loyalty",
      },
    );
    const second = create(
      "ext.loyalty.points_awarded",
      { orderId: "o2", points: 3 },
      {
        staffId: "plugin:loyalty",
        outletId: "kl2",
      },
    );
    expect(first).toMatchObject({
      type: "ext.loyalty.points_awarded",
      tenantId: "t1",
      outletId: "kl1",
      deviceId: "plugin:loyalty",
      deviceSeq: 1,
      payload: { orderId: "o1", points: 12 },
    });
    expect(first.orderId).toBeUndefined();
    expect(second).toMatchObject({ deviceSeq: 2, outletId: "kl2" });
    expect(second.id > first.id).toBe(true);
  });

  it("rejects bad types and oversized payloads without taking a sequence number", () => {
    const create = factory();
    expect(() =>
      create("ext.Loyalty.x" as `ext.${string}`, {}, { staffId: "plugin:loyalty" }),
    ).toThrow(EventValidationError);
    const big = { blob: "x".repeat(MAX_EXTENSION_PAYLOAD_BYTES) };
    expect(() => create("ext.loyalty.big", big, { staffId: "plugin:loyalty" })).toThrow(
      /larger than/,
    );
    // Counted in UTF-8 bytes: 2-, 3- and 4-byte characters.
    const wide = { text: "é中😀".repeat(Math.ceil(MAX_EXTENSION_PAYLOAD_BYTES / 9)) };
    expect(() => create("ext.loyalty.wide", wide, { staffId: "plugin:loyalty" })).toThrow(
      /larger than/,
    );
    expect(
      create("ext.loyalty.ok", { text: "é中😀" }, { staffId: "plugin:loyalty" }).deviceSeq,
    ).toBe(1);
  });

  it("parse alongside core events", () => {
    const extension = factory()(
      "ext.loyalty.points_awarded",
      { points: 1 },
      {
        staffId: "plugin:loyalty",
      },
    );
    expect(parseAnyEvent(JSON.parse(JSON.stringify(extension)))).toEqual(extension);

    let seq = 0;
    const core = createEventFactory({
      tenantId: "t1",
      outletId: "kl1",
      deviceId: "dev-1",
      nextDeviceSeq: () => ++seq,
      now: () => at,
    })("shift.closed", { shiftId: "s1", countedCash: sen(0) }, { staffId: "staff-1" });
    expect(parseAnyEvent(core)).toEqual(core);

    expect(() => parseAnyEvent({ ...extension, orderId: "o1" })).toThrow(EventValidationError);
    expect(() => parseAnyEvent({ ...extension, payload: [] })).toThrow(EventValidationError);
    expect(() => parseAnyEvent({ ...extension, type: "ext.loyalty" })).toThrow(
      EventValidationError,
    );
    expect(() => parseAnyEvent(null)).toThrow(EventValidationError);
  });
});
