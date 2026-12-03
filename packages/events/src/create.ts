import { type Event, type EventPayloads, type EventType, schemaVersionOf } from "@openkedai/core";
import { monotonicFactory } from "ulid";
import { EventValidationError, parseEvent } from "./parse";
import { payloadSchemas } from "./schemas";

export type EventSource = {
  tenantId: string;
  outletId: string;
  deviceId: string;
  /** Returns this device's next sequence number (1, 2, 3…); the caller persists it. */
  nextDeviceSeq: () => number;
  /** Clock, for tests. Defaults to the device clock. */
  now?: () => Date;
};

export type EventMeta = { staffId: string; orderId?: string };

export type CreateEvent = <T extends EventType>(
  type: T,
  payload: EventPayloads[T],
  meta: EventMeta,
) => Event<T>;

/**
 * Returns a function that creates validated events for one device, with
 * monotonic ULIDs and the device's sequence numbers. The payload is checked
 * before a sequence number is taken, so a rejected event leaves no gap.
 */
export function createEventFactory(source: EventSource): CreateEvent {
  const now = source.now ?? (() => new Date());
  const ulid = monotonicFactory();

  return <T extends EventType>(type: T, payload: EventPayloads[T], meta: EventMeta) => {
    const checked = payloadSchemas[type].safeParse(payload);
    if (!checked.success) throw new EventValidationError(checked.error);

    const at = now();
    return parseEvent({
      id: ulid(at.getTime()),
      type,
      schemaVersion: schemaVersionOf(type),
      tenantId: source.tenantId,
      outletId: source.outletId,
      deviceId: source.deviceId,
      staffId: meta.staffId,
      ...(meta.orderId !== undefined && { orderId: meta.orderId }),
      deviceSeq: source.nextDeviceSeq(),
      occurredAt: isoWithOffset(at),
      payload,
    }) as Event<T>;
  };
}

/** ISO-8601 in the device's local time with its UTC offset, e.g. `2026-10-27T20:15:00.000+08:00`. */
export function isoWithOffset(date: Date): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const local = new Date(date.getTime() + offsetMinutes * 60_000).toISOString().slice(0, -1);
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absolute = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, "0");
  const minutes = String(absolute % 60).padStart(2, "0");
  return `${local}${sign}${hours}:${minutes}`;
}
