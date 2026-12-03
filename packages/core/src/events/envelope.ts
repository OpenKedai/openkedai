/**
 * Every state change is an immutable event (ADR 0004). Devices create events
 * locally; a hub, when there is one, stores them by `id` so resending is safe.
 */
export type EventEnvelope<TType extends string = string, TPayload = unknown> = {
  /** ULID generated on the device: unique and sortable by creation time. */
  id: string;
  type: TType;
  /** Version of this event type's payload, so old events can be upgraded. */
  schemaVersion: number;
  tenantId: string;
  outletId: string;
  deviceId: string;
  staffId: string;
  /** Set on order events. */
  orderId?: string;
  /** Monotonic per device, for gap detection during sync. */
  deviceSeq: number;
  /** ISO-8601 timestamp with offset, from the device clock. */
  occurredAt: string;
  /** Set by the hub when it stores the event. */
  receivedAt?: string;
  payload: TPayload;
};
