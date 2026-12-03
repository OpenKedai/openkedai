/** Helpers for building shift events in tests. */
import type { EventPayloads, ShiftEvent, ShiftEventType } from "../events";
import { sen } from "../money";

export function sev<T extends ShiftEventType>(
  id: string,
  type: T,
  payload: Omit<EventPayloads[T], "shiftId"> & { shiftId?: string },
  overrides: Partial<ShiftEvent> = {},
): ShiftEvent {
  return {
    id,
    type,
    schemaVersion: 1,
    tenantId: "t1",
    outletId: "kl1",
    deviceId: "dev-1",
    staffId: "staff-1",
    deviceSeq: 1,
    occurredAt: "2026-10-27T08:00:00+08:00",
    payload: { shiftId: "s1", ...payload },
    ...overrides,
  } as ShiftEvent;
}

export const openShift = (id: string, float = 20000, number = 1): ShiftEvent =>
  sev(id, "shift.opened", { number, openingFloat: sen(float) });

export const cashIn = (id: string, amount: number, reason = "Top up float"): ShiftEvent =>
  sev(id, "shift.cash_movement", { direction: "in", amount: sen(amount), reason });

export const cashOut = (id: string, amount: number, reason = "Ice delivery"): ShiftEvent =>
  sev(id, "shift.cash_movement", { direction: "out", amount: sen(amount), reason });

export const closeShift = (id: string, counted: number): ShiftEvent =>
  sev(id, "shift.closed", { countedCash: sen(counted) });
