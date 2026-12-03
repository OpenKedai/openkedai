import type { EventEnvelope } from "./envelope";
import type * as P from "./payloads";
import type { PaymentMethod } from "./payloads";

/** Payload type for each event type. */
export type EventPayloads = {
  "order.opened": P.OrderOpened;
  "order.item_added": P.OrderItemAdded;
  "order.item_changed": P.OrderItemChanged;
  "order.item_voided": P.OrderItemVoided;
  "order.discount_applied": P.OrderDiscountApplied;
  "order.service_charge_set": P.OrderServiceChargeSet;
  "order.sent_to_kitchen": P.OrderSentToKitchen;
  "order.fields_set": P.OrderFieldsSet;
  "order.payment_recorded": P.OrderPaymentRecorded;
  "order.closed": P.OrderClosed;
  "order.refunded": P.OrderRefunded;
  "order.split_set": P.OrderSplitSet;
  "order.part_closed": P.OrderPartClosed;
  "order.items_moved_out": P.OrderItemsMovedOut;
  "order.items_moved_in": P.OrderItemsMovedIn;
  "order.table_set": P.OrderTableSet;
  "order.bill_printed": P.OrderBillPrinted;
  "order.cancelled": P.OrderCancelled;
  "order.table_released": P.OrderTableReleased;
  "order.kitchen_bumped": P.OrderKitchenBumped;
  "order.kitchen_recalled": P.OrderKitchenRecalled;
  "shift.opened": P.ShiftOpened;
  "shift.cash_movement": P.ShiftCashMovement;
  "shift.closed": P.ShiftClosed;
  "staff.clocked_in": P.StaffClockedIn;
  "staff.clocked_out": P.StaffClockedOut;
  "staff.attendance_corrected": P.StaffAttendanceCorrected;
  "stock.received": P.StockReceived;
  "stock.adjusted": P.StockAdjusted;
  "stock.counted": P.StockCounted;
};

export type EventType = keyof EventPayloads;

export type Event<T extends EventType = EventType> = {
  [K in T]: EventEnvelope<K, EventPayloads[K]>;
}[T];

export type OrderEventType = Extract<EventType, `order.${string}`>;
export type OrderEvent = Event<OrderEventType> & { orderId: string };
export type ShiftEventType = Extract<EventType, `shift.${string}`>;
export type ShiftEvent = Event<ShiftEventType>;
/** Attendance (ADR 0034): clocking in and out, and corrections. Never part of an order. */
export type StaffEventType = Extract<EventType, `staff.${string}`>;
export type StaffEvent = Event<StaffEventType>;
/** Stock movements (ADR 0040). Never part of an order; sales move stock through the projection. */
export type StockEventType = Extract<EventType, `stock.${string}`>;
export type StockEvent = Event<StockEventType>;

/**
 * Type of an event a plugin defines (ADR 0018): `ext.<plugin id>.<name>`, for
 * example `ext.loyalty.points_awarded`.
 */
export type ExtensionEventType = `ext.${string}`;

/**
 * An event a plugin defined. It never belongs to an order (`orderId` is unset;
 * it refers to orders in its payload), so order and shift projections never see
 * it, and it can't change money.
 */
export type ExtensionEvent = EventEnvelope<ExtensionEventType, Record<string, unknown>> & {
  orderId?: undefined;
};

/** Any event the log can hold: a core event or a plugin's extension event. */
export type AnyEvent = Event | ExtensionEvent;

export function isExtensionEvent(event: AnyEvent): event is ExtensionEvent {
  return event.type.startsWith("ext.");
}

export const EVENT_TYPES = [
  "order.opened",
  "order.item_added",
  "order.item_changed",
  "order.item_voided",
  "order.discount_applied",
  "order.service_charge_set",
  "order.sent_to_kitchen",
  "order.fields_set",
  "order.payment_recorded",
  "order.closed",
  "order.refunded",
  "order.split_set",
  "order.part_closed",
  "order.items_moved_out",
  "order.items_moved_in",
  "order.table_set",
  "order.bill_printed",
  "order.cancelled",
  "order.table_released",
  "order.kitchen_bumped",
  "order.kitchen_recalled",
  "shift.opened",
  "shift.cash_movement",
  "shift.closed",
  "staff.clocked_in",
  "staff.clocked_out",
  "staff.attendance_corrected",
  "stock.received",
  "stock.adjusted",
  "stock.counted",
] as const satisfies readonly EventType[];

/** The attendance event types (ADR 0034), for reading them from a store. */
export const STAFF_EVENT_TYPES: readonly StaffEventType[] = [
  "staff.clocked_in",
  "staff.clocked_out",
  "staff.attendance_corrected",
];

/** The stock event types (ADR 0040). */
export const STOCK_EVENT_TYPES: readonly StockEventType[] = [
  "stock.received",
  "stock.adjusted",
  "stock.counted",
];

export function isStockEvent(event: AnyEvent): event is StockEvent {
  return (STOCK_EVENT_TYPES as readonly string[]).includes(event.type);
}

type Never<T extends never> = T;
/** Fails to compile when a core event type is missing from `EVENT_TYPES`. */
export type UnlistedEventType = Never<Exclude<EventType, (typeof EVENT_TYPES)[number]>>;

const KNOWN_TYPES = new Set<string>(EVENT_TYPES);

/**
 * Whether this release knows a core event type. Events from a newer release may carry types it
 * doesn't (ADR 0030): they are stored and passed on, but the order and shift replays skip them.
 */
export function isKnownEventType(type: string): boolean {
  return KNOWN_TYPES.has(type);
}

export const PAYMENT_METHODS = [
  "cash",
  "card",
  "qr",
  "ewallet",
  "other",
] as const satisfies readonly PaymentMethod[];

/** Payload version of every event type not listed in `EVENT_SCHEMA_VERSIONS`. */
export const SCHEMA_VERSION = 1;

/**
 * Event types whose payload version went up (ADR 0030). `order.opened` is 2 since its channel
 * may be `retail`, which releases before ADR 0038 can't read. `order.item_added` and
 * `order.items_moved_in` are 2 since a line may carry a `unit` (ADR 0039), which releases before
 * it would total as pieces. Readers accept every version; a version-1 line never has a unit.
 */
export const EVENT_SCHEMA_VERSIONS: Partial<Record<EventType, number>> = {
  "order.opened": 2,
  "order.item_added": 2,
  "order.items_moved_in": 2,
};

/** The `schemaVersion` a new event of this type is written with. */
export function schemaVersionOf(type: string): number {
  return EVENT_SCHEMA_VERSIONS[type as EventType] ?? SCHEMA_VERSION;
}
