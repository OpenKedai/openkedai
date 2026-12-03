import { type Event, isKnownEventType, type ShiftEvent } from "../events";
import { compareIds, mergeByDevice, uniqueById } from "../events/merge";
import type { Stamp } from "../order";
import type { Shift } from "./types";

/**
 * Applies one event to a shift and returns the new shift. Pure and idempotent,
 * like `applyEvent` for orders: an event that cannot apply is kept in `conflicts`.
 */
export function applyShiftEvent(shift: Shift | null, event: ShiftEvent): Shift | null {
  // A type from a newer release (ADR 0030): kept in the log, but this release can't apply it.
  if (!isKnownEventType(event.type)) return shift;
  if (!shift) return event.type === "shift.opened" ? openShift(event) : null;
  if (shift.eventIds.includes(event.id)) return shift;

  const applied = { ...shift, eventIds: [...shift.eventIds, event.id] };
  const result = apply(applied, event, { at: event.occurredAt, by: event.staffId });
  return typeof result === "string"
    ? { ...applied, conflicts: [...shift.conflicts, { eventId: event.id, reason: result }] }
    : result;
}

/** Rebuilds a shift from its events in any order: the opening first, then `mergeByDevice`. */
export function replayShift(events: readonly ShiftEvent[]): Shift | null {
  const unique = uniqueById(events);
  const opening = unique.filter(isOpening).sort((a, b) => compareIds(a.id, b.id));
  const rest = mergeByDevice(unique.filter((event) => !isOpening(event)));
  return [...opening, ...rest].reduce<Shift | null>(applyShiftEvent, null);
}

function apply(shift: Shift, event: ShiftEvent, stamp: Stamp): Shift | string {
  if (event.payload.shiftId !== shift.id) {
    return `The event belongs to shift ${event.payload.shiftId}`;
  }
  if (event.type === "shift.opened") return "The shift is already open";
  if (shift.status === "closed") return "The shift is closed";
  if (event.type === "shift.closed") {
    return {
      ...shift,
      status: "closed",
      closed: { ...stamp, countedCash: event.payload.countedCash },
    };
  }
  const { direction, amount, reason } = event.payload;
  if (amount <= 0) return "A cash movement needs an amount";
  if (reason.trim() === "") return "A cash movement needs a reason";
  return {
    ...shift,
    movements: [...shift.movements, { eventId: event.id, direction, amount, reason, ...stamp }],
  };
}

function openShift({ payload, ...event }: Event<"shift.opened">): Shift {
  return {
    id: payload.shiftId,
    tenantId: event.tenantId,
    outletId: event.outletId,
    deviceId: event.deviceId,
    number: payload.number,
    status: "open",
    openingFloat: payload.openingFloat,
    opened: { at: event.occurredAt, by: event.staffId },
    movements: [],
    conflicts: [],
    eventIds: [event.id],
  };
}

function isOpening(event: ShiftEvent): boolean {
  return event.type === "shift.opened";
}
