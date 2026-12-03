/**
 * Shared contract tests for `EventStore` implementations. Every adapter
 * (better-sqlite3, expo-sqlite, …) runs this suite against itself:
 *
 *   describeEventStoreContract("better-sqlite3", async () => ({ store, close }));
 */
import {
  type Event,
  type ExtensionEvent,
  type OrderEvent,
  replayOrder,
  sen,
} from "@openkedai/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EventStore } from "./types";

export type StoreFactory = () => Promise<{ store: EventStore; close?: () => void | Promise<void> }>;

/** A valid ULID-shaped id that sorts by `n`. */
const id = (n: number) => `01JBQ5Z8X9K3M4N5P6Q7R8S${String(n).padStart(3, "0")}`;

function event(n: number, overrides: Partial<Event> = {}): Event {
  return {
    id: id(n),
    type: "order.item_added",
    schemaVersion: 1,
    tenantId: "t1",
    outletId: "kl1",
    deviceId: "dev-1",
    staffId: "staff-1",
    orderId: "o1",
    deviceSeq: n,
    occurredAt: "2026-10-27T12:00:00+08:00",
    payload: {
      lineId: `l${n}`,
      productId: "nasi-lemak",
      name: "Nasi lemak",
      unitPrice: sen(1290),
      quantity: 1,
      modifiers: [],
      tax: { code: "SR6", kind: "standard", rateBasisPoints: 600 },
      serviceCharge: true,
    },
    ...overrides,
  } as Event;
}

const opened = (n: number, orderId = "o1"): Event =>
  ({
    ...event(n, { orderId }),
    type: "order.opened",
    payload: {
      channel: "dine_in",
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
      serviceChargeBase: "before_tax",
    },
  }) as Event;

export function describeEventStoreContract(name: string, factory: StoreFactory): void {
  describe(`EventStore contract: ${name}`, () => {
    let store: EventStore;
    let close: (() => void | Promise<void>) | undefined;

    beforeEach(async () => {
      ({ store, close } = await factory());
    });
    afterEach(async () => {
      await close?.();
    });

    it("stores events and returns them unchanged", async () => {
      const withReceipt = event(2, { receivedAt: "2026-10-27T04:00:01.000Z" });
      const shift = {
        ...event(3),
        orderId: undefined,
        type: "shift.opened",
        payload: { shiftId: "s1", number: 1, openingFloat: sen(20000) },
      } as Event;
      delete (shift as { orderId?: string }).orderId;

      expect(await store.append([event(1), withReceipt, shift])).toEqual({
        inserted: [id(1), id(2), id(3)],
        duplicates: [],
      });
      expect(await store.get(id(1))).toEqual(event(1));
      expect(await store.get(id(2))).toEqual(withReceipt);
      expect(await store.get(id(3))).toEqual(shift);
      expect(await store.get(id(999))).toBeUndefined();
    });

    it("ignores events it already has, so resending is always safe", async () => {
      await store.append([event(1), event(2)]);
      expect(await store.append([event(1), event(2), event(3)])).toEqual({
        inserted: [id(3)],
        duplicates: [id(1), id(2)],
      });
      expect(await store.append([event(4), event(4)])).toEqual({
        inserted: [id(4)],
        duplicates: [id(4)],
      });
      expect((await store.since(0, 100)).events).toHaveLength(4);
    });

    it("keeps the first copy of an id", async () => {
      await store.append([event(1)]);
      await store.append([event(1, { staffId: "someone-else" })]);
      expect((await store.get(id(1)))?.staffId).toBe("staff-1");
    });

    it("accepts an empty batch and large batches", async () => {
      expect(await store.append([])).toEqual({ inserted: [], duplicates: [] });
      const many = Array.from({ length: 130 }, (_, i) => event(i + 1));
      const result = await store.append(many);
      expect(result.inserted).toHaveLength(130);
      expect((await store.since(0, 1000)).events.map((e) => e.id)).toEqual(many.map((e) => e.id));
    });

    it("lists an order's events by id", async () => {
      await store.append([
        event(3),
        opened(1),
        event(2),
        opened(4, "o2"),
        event(5, { orderId: "o2" }),
      ]);
      expect((await store.forOrder("o1")).map((e) => e.id)).toEqual([id(1), id(2), id(3)]);
      expect((await store.forOrder("o2")).map((e) => e.id)).toEqual([id(4), id(5)]);
      expect(await store.forOrder("nope")).toEqual([]);
    });

    it("lists several orders' events by id, and up to a cursor (ADR 0040)", async () => {
      const closed = {
        ...event(6, { orderId: "o2" }),
        type: "order.closed",
        payload: { receiptNumber: "KL1-T1-0001" },
      } as Event;
      await store.append([event(3), opened(1), opened(4, "o2"), event(5, { orderId: "o2" })]);
      const { cursor } = await store.since(0, 100);
      await store.append([closed, opened(7, "o3"), event(2)]);
      const end = (await store.since(0, 100)).cursor;
      expect((await store.forOrders(["o1", "o2"], cursor)).map((e) => e.id)).toEqual([
        id(1),
        id(3),
        id(4),
        id(5),
      ]);
      expect((await store.forOrders(["o2", "o1", "o2"], end)).map((e) => e.id)).toEqual([
        id(1),
        id(2),
        id(3),
        id(4),
        id(5),
        id(6),
      ]);
      expect(await store.forOrders([], end)).toEqual([]);
      const many = Array.from({ length: 1200 }, (_, n) => `x${n}`);
      expect((await store.forOrders([...many, "o2"], end)).map((e) => e.id)).toEqual([
        id(4),
        id(5),
        id(6),
      ]);
    });

    it("pages through events in storage order with a cursor", async () => {
      await store.append([event(3), event(1)]);
      await store.append([event(2)]);
      const first = await store.since(0, 2);
      expect(first.events.map((e) => e.id)).toEqual([id(3), id(1)]);
      const second = await store.since(first.cursor, 2);
      expect(second.events.map((e) => e.id)).toEqual([id(2)]);
      const end = await store.since(second.cursor, 2);
      expect(end).toEqual({ events: [], cursor: second.cursor });
    });

    it("reports each device's highest sequence number", async () => {
      expect(await store.lastDeviceSeq("dev-1")).toBe(0);
      await store.append([event(1), event(7), event(3), event(9, { deviceId: "dev-2" })]);
      expect(await store.lastDeviceSeq("dev-1")).toBe(7);
      expect(await store.lastDeviceSeq("dev-2")).toBe(9);
    });

    it("lists orders that are open", async () => {
      expect(await store.openOrderIds()).toEqual([]);
      const closed = {
        ...event(5, { orderId: "o2" }),
        type: "order.closed",
        payload: { receiptNumber: "KL1-T1-0001" },
      } as Event;
      const cancelled = {
        ...event(6, { orderId: "o3" }),
        type: "order.cancelled",
        payload: { reason: "merged", mergedInto: "o1" },
      } as Event;
      await store.append([opened(1), opened(2, "o2"), opened(3, "o3"), event(4), closed]);
      expect(await store.openOrderIds()).toEqual(["o1", "o3"]);
      await store.append([cancelled]);
      expect(await store.openOrderIds()).toEqual(["o1"]);
    });

    it("lists orders closed since a time, the most recent first", async () => {
      const close = (n: number, orderId: string, at: string) =>
        ({
          ...event(n, { orderId, occurredAt: at }),
          type: "order.closed",
          payload: { receiptNumber: `KL1-T1-000${n}` },
        }) as Event;
      await store.append([
        opened(1, "o1"),
        opened(2, "o2"),
        opened(3, "o3"),
        close(4, "o1", "2026-10-27T09:00:00+08:00"),
        close(5, "o2", "2026-10-28T10:00:00+08:00"),
        close(6, "o3", "2026-10-28T09:30:00+08:00"),
      ]);
      expect(await store.closedOrderIds("2026-10-28T00:00:00+08:00")).toEqual(["o2", "o3"]);
      expect(await store.closedOrderIds("2026-10-29T00:00:00+08:00")).toEqual([]);
    });

    it("finds orders by the end of their receipt number and the close's date (ADR 0042)", async () => {
      const close = (
        n: number,
        orderId: string,
        receiptNumber: string,
        at: string,
        partId?: string,
      ) =>
        ({
          ...event(n, { orderId, occurredAt: at }),
          type: partId ? "order.part_closed" : "order.closed",
          payload: partId ? { partId, receiptNumber } : { receiptNumber },
        }) as Event;
      await store.append([
        ...["o1", "o2", "o3", "o4", "o5", "o6"].map((orderId, i) => opened(i + 1, orderId)),
        close(7, "o1", "KL1-T2-0042", "2026-12-02T09:00:00+08:00"),
        close(8, "o2", "KL1-T12-0042", "2026-12-02T10:00:00+08:00"),
        close(9, "o3", "KL1-T2-0042", "2026-12-01T23:59:00+08:00"),
        close(10, "o4", "K%_1-T2-0042", "2026-12-02T11:00:00+08:00", "p1"),
        close(11, "o5", "KL1-T2-0043", "2026-12-02T12:00:00+08:00"),
        close(12, "o6", "KL1-T2-0042", "2026-12-03T00:00:00+08:00"),
      ]);
      const day = { fromDate: "2026-12-02", toDate: "2026-12-02", limit: 10 };
      // Another device's -T12-0042 isn't -T2-0042; a part's close counts; newest first.
      expect(await store.receiptOrderIds({ ...day, ending: "-T2-0042" })).toEqual(["o4", "o1"]);
      expect(await store.receiptOrderIds({ ...day, ending: "-0042" })).toEqual(["o4", "o2", "o1"]);
      expect(await store.receiptOrderIds({ ...day, ending: "-0042", limit: 1 })).toEqual(["o4"]);
      expect(
        await store.receiptOrderIds({
          ending: "-T2-0042",
          fromDate: "2026-12-01",
          toDate: "2026-12-03",
          limit: 10,
        }),
      ).toEqual(["o6", "o4", "o1", "o3"]);
      // `%` and `_` in an outlet code are plain characters.
      expect(await store.receiptOrderIds({ ...day, ending: "%_1-T2-0042" })).toEqual(["o4"]);
      expect(await store.receiptOrderIds({ ...day, ending: "_-T2-0042" })).toEqual([]);
      expect(
        await store.receiptOrderIds({
          ending: "-T2-0042",
          fromDate: "2026-11-01",
          toDate: "2026-11-30",
          limit: 10,
        }),
      ).toEqual([]);
    });

    it("lists orders sent to the kitchen since a time, oldest send first", async () => {
      const kitchen = (n: number, orderId: string, at: string, type = "order.sent_to_kitchen") =>
        ({
          ...event(n, { orderId, occurredAt: at }),
          type,
          payload:
            type === "order.sent_to_kitchen"
              ? { lineIds: ["l1"] }
              : { moveId: "m1", fromOrderId: "o1", lines: [] },
        }) as Event;
      await store.append([
        opened(1, "o1"),
        opened(2, "o2"),
        opened(3, "o3"),
        kitchen(4, "o1", "2026-10-27T09:00:00+08:00"),
        kitchen(5, "o2", "2026-10-28T10:00:00+08:00"),
        kitchen(6, "o3", "2026-10-28T09:30:00+08:00", "order.items_moved_in"),
        kitchen(7, "o2", "2026-10-28T10:05:00+08:00"),
      ]);
      expect(await store.kitchenOrderIds("2026-10-28T00:00:00+08:00")).toEqual(["o3", "o2"]);
      expect(await store.kitchenOrderIds("2026-10-29T00:00:00+08:00")).toEqual([]);
    });

    it("lists events of some types since a time, by id (ADR 0034)", async () => {
      const clock = (n: number, type: string, at: string): Event => {
        const { orderId: _, ...base } = event(n, { occurredAt: at });
        return { ...base, type, payload: { staffMemberId: "ali" } } as Event;
      };
      await store.append([
        clock(3, "staff.clocked_out", "2026-10-28T17:00:00+08:00"),
        clock(1, "staff.clocked_in", "2026-10-27T09:00:00+08:00"),
        clock(2, "staff.clocked_in", "2026-10-28T09:00:00+08:00"),
        opened(4, "o1"),
      ]);
      const types = ["staff.clocked_in", "staff.clocked_out"];
      const since = await store.ofTypes(types, "2026-10-28T00:00:00+08:00");
      expect(since.map((stored) => stored.id)).toEqual([id(2), id(3)]);
      expect(since[0]).toMatchObject({
        type: "staff.clocked_in",
        payload: { staffMemberId: "ali" },
      });
      expect(await store.ofTypes(["staff.clocked_in"], "")).toHaveLength(2);
      expect(await store.ofTypes([], "")).toEqual([]);
    });

    it("lists a shift's events and the payments and closes taken in it", async () => {
      const shiftEvent = (n: number, shiftId: string, deviceId = "dev-1"): Event => {
        const { orderId: _, ...base } = event(n, { deviceId });
        return {
          ...base,
          type: "shift.opened",
          payload: { shiftId, number: n, openingFloat: sen(20000) },
        } as Event;
      };
      const paid = {
        ...event(4),
        type: "order.payment_recorded",
        payload: {
          paymentId: "p1",
          method: "card",
          amount: sen(1868),
          rounding: sen(0),
          shiftId: "s1",
        },
      } as Event;
      const closed = {
        ...event(5),
        type: "order.closed",
        payload: { receiptNumber: "KL1-T1-0001", shiftId: "s1" },
      } as Event;
      await store.append([closed, opened(2), shiftEvent(1, "s1"), event(3), paid]);
      await store.append([shiftEvent(6, "s2"), shiftEvent(7, "s3", "dev-2")]);

      expect((await store.forShift("s1")).map((e) => e.id)).toEqual([id(1), id(4), id(5)]);
      expect(await store.forShift("s1")).toContainEqual(paid);
      expect(await store.forShift("nope")).toEqual([]);
      expect(await store.shiftIds("dev-1", 10)).toEqual(["s2", "s1"]);
      expect(await store.shiftIds("dev-1", 1)).toEqual(["s2"]);
      expect(await store.shiftIds("dev-2", 10)).toEqual(["s3"]);
      expect(await store.shiftIds("dev-3", 10)).toEqual([]);
    });

    it("stores plugins' extension events apart from orders and shifts", async () => {
      const { orderId: _, ...base } = event(3);
      const extension: ExtensionEvent = {
        ...base,
        type: "ext.loyalty.points_awarded",
        deviceId: "plugin:loyalty",
        payload: { orderId: "o1", shiftId: "s1", points: 12 },
      };
      await store.append([opened(1), event(2), extension]);
      expect(await store.get(id(3))).toEqual(extension);
      expect((await store.since(0, 10)).events).toContainEqual(extension);
      expect((await store.forOrder("o1")).map((e) => e.id)).toEqual([id(1), id(2)]);
      expect(await store.forShift("s1")).toEqual([]);
      expect(await store.lastDeviceSeq("plugin:loyalty")).toBe(3);
    });

    it("replays a stored order to the same state every time", async () => {
      await store.append([opened(1), event(2), event(3), event(2)]);
      const first = replayOrder((await store.forOrder("o1")) as OrderEvent[]);
      const second = replayOrder((await store.forOrder("o1")) as OrderEvent[]);
      expect(first?.lines).toHaveLength(2);
      expect(second).toEqual(first);
    });
  });
}
