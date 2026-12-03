import type { EventPayloads, EventType } from "@openkedai/core";
import { describe, expectTypeOf, it } from "vitest";
import type { z } from "zod";
import type { payloadSchemas } from "./schemas";

type Parsed<T extends EventType> = z.output<(typeof payloadSchemas)[T]>;

describe("payload schemas", () => {
  it("produce exactly core's payload types", () => {
    expectTypeOf<Parsed<"order.opened">>().toEqualTypeOf<EventPayloads["order.opened"]>();
    expectTypeOf<Parsed<"order.item_added">>().toEqualTypeOf<EventPayloads["order.item_added"]>();
    expectTypeOf<Parsed<"order.item_changed">>().toEqualTypeOf<
      EventPayloads["order.item_changed"]
    >();
    expectTypeOf<Parsed<"order.item_voided">>().toEqualTypeOf<EventPayloads["order.item_voided"]>();
    expectTypeOf<Parsed<"order.discount_applied">>().toEqualTypeOf<
      EventPayloads["order.discount_applied"]
    >();
    expectTypeOf<Parsed<"order.service_charge_set">>().toEqualTypeOf<
      EventPayloads["order.service_charge_set"]
    >();
    expectTypeOf<Parsed<"order.sent_to_kitchen">>().toEqualTypeOf<
      EventPayloads["order.sent_to_kitchen"]
    >();
    expectTypeOf<Parsed<"order.fields_set">>().toEqualTypeOf<EventPayloads["order.fields_set"]>();
    expectTypeOf<Parsed<"order.payment_recorded">>().toEqualTypeOf<
      EventPayloads["order.payment_recorded"]
    >();
    expectTypeOf<Parsed<"order.closed">>().toEqualTypeOf<EventPayloads["order.closed"]>();
    expectTypeOf<Parsed<"order.refunded">>().toEqualTypeOf<EventPayloads["order.refunded"]>();
    expectTypeOf<Parsed<"order.split_set">>().toEqualTypeOf<EventPayloads["order.split_set"]>();
    expectTypeOf<Parsed<"order.part_closed">>().toEqualTypeOf<EventPayloads["order.part_closed"]>();
    expectTypeOf<Parsed<"order.items_moved_out">>().toEqualTypeOf<
      EventPayloads["order.items_moved_out"]
    >();
    expectTypeOf<Parsed<"order.items_moved_in">>().toEqualTypeOf<
      EventPayloads["order.items_moved_in"]
    >();
    expectTypeOf<Parsed<"order.table_set">>().toEqualTypeOf<EventPayloads["order.table_set"]>();
    expectTypeOf<Parsed<"order.bill_printed">>().toEqualTypeOf<
      EventPayloads["order.bill_printed"]
    >();
    expectTypeOf<Parsed<"order.cancelled">>().toEqualTypeOf<EventPayloads["order.cancelled"]>();
    expectTypeOf<Parsed<"order.table_released">>().toEqualTypeOf<
      EventPayloads["order.table_released"]
    >();
    expectTypeOf<Parsed<"order.kitchen_bumped">>().toEqualTypeOf<
      EventPayloads["order.kitchen_bumped"]
    >();
    expectTypeOf<Parsed<"order.kitchen_recalled">>().toEqualTypeOf<
      EventPayloads["order.kitchen_recalled"]
    >();
    expectTypeOf<Parsed<"shift.opened">>().toEqualTypeOf<EventPayloads["shift.opened"]>();
    expectTypeOf<Parsed<"shift.cash_movement">>().toEqualTypeOf<
      EventPayloads["shift.cash_movement"]
    >();
    expectTypeOf<Parsed<"shift.closed">>().toEqualTypeOf<EventPayloads["shift.closed"]>();
    expectTypeOf<Parsed<"staff.clocked_in">>().toEqualTypeOf<EventPayloads["staff.clocked_in"]>();
    expectTypeOf<Parsed<"staff.clocked_out">>().toEqualTypeOf<EventPayloads["staff.clocked_out"]>();
    expectTypeOf<Parsed<"staff.attendance_corrected">>().toEqualTypeOf<
      EventPayloads["staff.attendance_corrected"]
    >();
    expectTypeOf<Parsed<"stock.received">>().toEqualTypeOf<EventPayloads["stock.received"]>();
    expectTypeOf<Parsed<"stock.adjusted">>().toEqualTypeOf<EventPayloads["stock.adjusted"]>();
    expectTypeOf<Parsed<"stock.counted">>().toEqualTypeOf<EventPayloads["stock.counted"]>();
  });
});
