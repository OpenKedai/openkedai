import type { AnyEvent, Event } from "@openkedai/core";

export type AppendResult = {
  /** Ids newly stored, in the order given. */
  inserted: string[];
  /** Ids that were already stored (or repeated in the batch) and were ignored. */
  duplicates: string[];
};

/**
 * Where events are kept: the POS device's SQLite database or a hub's. Every
 * implementation must pass the shared contract suite in `./contract`.
 *
 * There are no update or delete methods: events are append-only (ADR 0004).
 */
export interface EventStore {
  /**
   * Stores events by id: core events and plugins' extension events (ADR 0018).
   * Resending is always safe: known ids are ignored, the first copy wins.
   */
  append(events: readonly AnyEvent[]): Promise<AppendResult>;
  get(id: string): Promise<AnyEvent | undefined>;
  /** An order's events, sorted by id. Never extension events: they have no order. */
  forOrder(orderId: string): Promise<Event[]>;
  /**
   * The events of several orders stored at or before cursor `through` (a `since` cursor), sorted
   * by id: what the stock projection replays (ADR 0040). Bounded, so a batch read again after an
   * interruption sees exactly what it saw the first time.
   */
  forOrders(orderIds: readonly string[], through: number): Promise<Event[]>;
  /**
   * Events stored after cursor `after` (0 for the start), in storage order, for
   * sync and plugin consumers. Includes extension events.
   */
  since(after: number, limit: number): Promise<{ events: AnyEvent[]; cursor: number }>;
  /** Highest `deviceSeq` stored for a device, or 0. */
  lastDeviceSeq(deviceId: string): Promise<number>;
  /** Ids of orders that were opened and are not closed or cancelled yet, oldest first. */
  openOrderIds(): Promise<string[]>;
  /**
   * Ids of orders closed at or after `since` (an ISO time, compared with the device times
   * the closes carry), most recently closed first: recent receipts and paid tables.
   */
  closedOrderIds(since: string): Promise<string[]>;
  /**
   * Ids of orders with a receipt number (on `order.closed` or `order.part_closed`) ending with
   * `ending`, closed on a local date from `fromDate` to `toDate` (YYYY-MM-DD, inclusive, compared
   * with the date the event's time carries), most recently closed first, at most `limit`
   * (ADR 0042).
   */
  receiptOrderIds(query: {
    ending: string;
    fromDate: string;
    toDate: string;
    limit: number;
  }): Promise<string[]>;
  /**
   * Ids of orders sent to the kitchen, or given items the kitchen already had, at or after
   * `since`, by their first such event: what a kitchen display shows (ADR 0026).
   */
  kitchenOrderIds(since: string): Promise<string[]>;
  /**
   * Events stamped with a shift (`payload.shiftId`), sorted by id: the shift's own
   * events and the payments, closes and refunds taken during it.
   */
  forShift(shiftId: string): Promise<Event[]>;
  /**
   * Events of these types at or after `since` (an ISO time, compared with the device times they
   * carry; `""` for all), sorted by id: attendance (ADR 0034).
   */
  ofTypes(types: readonly string[], since: string): Promise<AnyEvent[]>;
  /** A device's shifts, newest first (by `deviceSeq` of their `shift.opened` events). */
  shiftIds(deviceId: string, limit: number): Promise<string[]>;
}
