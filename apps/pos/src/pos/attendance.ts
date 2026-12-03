import {
  type Attendance,
  type AttendanceSession,
  attendance,
  clockedIn,
  type EventPayloads,
  STAFF_EVENT_TYPES,
} from "@openkedai/core";
import { findStaffByPin, getLocalSetting, type StaffMember, setLocalSetting } from "@openkedai/db";
import { isoWithOffset } from "@openkedai/events";
import { type PosContext, scopeOf } from "./context";

const CLOCK_IN_REQUIRED = "attendance.required";

/** Thrown when this device needs staff to clock in before selling and they haven't. */
export class ClockInRequiredError extends Error {
  constructor() {
    super("Clock in before selling");
    this.name = "ClockInRequiredError";
  }
}

/** Thrown when someone may not correct attendance, or change who sold a line. */
export class NotAllowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotAllowedError";
  }
}

/**
 * Whether staff must be clocked in to add items on this device (ADR 0034). Off by default: shops
 * that don't track hours see no change.
 */
export async function clockInRequired(ctx: PosContext): Promise<boolean> {
  return (await getLocalSetting(ctx.db, CLOCK_IN_REQUIRED)) === "true";
}

export async function setClockInRequired(ctx: PosContext, on: boolean): Promise<void> {
  await setLocalSetting(ctx.db, CLOCK_IN_REQUIRED, on ? "true" : "false");
}

/** The local date `days` from now on this device, `YYYY-MM-DD`. */
export function localDay(ctx: PosContext, days = 0): string {
  const date = new Date(ctx.now());
  date.setDate(date.getDate() + days);
  return isoWithOffset(date).slice(0, 10);
}

/** A local date and `HH:MM` on this device as an ISO time with its offset, or undefined. */
export function timeOn(date: string, hhmm: string): string | undefined {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const time = /^([01]?\d|2[0-3])[:.]?([0-5]\d)$/.exec(hhmm.trim());
  if (!day || !time) return undefined;
  const [, year, month, dayOfMonth] = day.map(Number) as [number, number, number, number];
  const [, hours, minutes] = time.map(Number) as [number, number, number];
  return isoWithOffset(new Date(year, month - 1, dayOfMonth, hours, minutes));
}

/**
 * A clock-out typed as `HH:MM` for a session that started at `after`: on the session's date, or
 * the next day when that would be before the clock-in (a session over midnight).
 */
export function timeAfter(after: string, hhmm: string): string | undefined {
  const date = after.slice(0, 10);
  const same = timeOn(date, hhmm);
  if (!same || Date.parse(same) > Date.parse(after)) return same;
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + 1);
  return timeOn(isoWithOffset(next).slice(0, 10), hhmm);
}

/**
 * Attendance on one local date, as this device knows it (with a hub, every device's clock
 * events once synced). Reads from the day before, for sessions over midnight.
 */
export async function attendanceOn(ctx: PosContext, date: string): Promise<Attendance> {
  const before = new Date(`${date}T12:00:00`);
  before.setDate(before.getDate() - 1);
  const since = isoWithOffset(before).slice(0, 10);
  const events = await ctx.events.ofTypes(STAFF_EVENT_TYPES, since);
  return attendance(events, {
    asOf: isoWithOffset(ctx.now()),
    period: { from: date, to: date },
  });
}

/** The session a staff member is clocked in to now, if any. */
export async function openSession(
  ctx: PosContext,
  staffMemberId: string,
): Promise<AttendanceSession | undefined> {
  const since = localDay(ctx, -1);
  const events = await ctx.events.ofTypes(STAFF_EVENT_TYPES, since);
  return clockedIn(attendance(events, { asOf: isoWithOffset(ctx.now()) }), staffMemberId);
}

/**
 * Clocks a staff member in or out, recorded by whoever is signed in (or by themselves, from the
 * PIN pad). Works offline like any event; independent of shifts (ADR 0017).
 */
export async function clock(
  ctx: PosContext,
  recordedBy: string,
  staffMemberId: string,
  kind: "in" | "out",
): Promise<{ kind: "in" | "out"; at: string }> {
  const type = kind === "in" ? "staff.clocked_in" : "staff.clocked_out";
  const event = ctx.createEvent(type, { staffMemberId }, { staffId: recordedBy });
  await ctx.events.append([event]);
  return { kind, at: event.occurredAt };
}

/** Clocks a staff member out if they are clocked in, else in: for the PIN pad's time clock. */
export async function toggleClock(
  ctx: PosContext,
  member: Pick<StaffMember, "id">,
): Promise<{ kind: "in" | "out"; at: string }> {
  const open = await openSession(ctx, member.id);
  return clock(ctx, member.id, member.id, open ? "out" : "in");
}

/**
 * The PIN pad's time clock: clocks in or out whoever the PIN belongs to, without signing them
 * in. Undefined when the PIN matches nobody.
 */
export async function clockByPin(
  ctx: PosContext,
  pin: string,
): Promise<{ member: StaffMember; kind: "in" | "out"; at: string } | undefined> {
  const member = await findStaffByPin(ctx.db, scopeOf(ctx), pin);
  return member && { member, ...(await toggleClock(ctx, member)) };
}

/** A clock time as shown: `HH:MM` in the time it was written with (the device's). */
export function clockTime(iso: string): string {
  return iso.slice(11, 16);
}

/** Minutes as whole hours and minutes, for `attendance.duration`. */
export function hoursAndMinutes(minutes: number): { hours: number; minutes: number } {
  return { hours: (minutes - (minutes % 60)) / 60, minutes: minutes % 60 };
}

export type CorrectionInput = EventPayloads["staff.attendance_corrected"];

/** Owners and managers correct attendance: add a missed clock time, or remove a wrong one. */
export async function correctAttendance(
  ctx: PosContext,
  by: Pick<StaffMember, "id" | "role">,
  input: CorrectionInput,
): Promise<void> {
  if (by.role === "cashier") throw new NotAllowedError("Only owners and managers correct hours");
  if (!input.reason.trim()) throw new Error("A correction needs a reason");
  if (!input.add && !input.remove) throw new Error("Add or remove a clock time");
  const event = ctx.createEvent(
    "staff.attendance_corrected",
    { ...input, reason: input.reason.trim() },
    { staffId: by.id },
  );
  await ctx.events.append([event]);
}

/** Throws `ClockInRequiredError` when this device needs the staff member clocked in to sell. */
export async function assertCanSell(ctx: PosContext, staffId: string): Promise<void> {
  if (!(await clockInRequired(ctx))) return;
  if (!(await openSession(ctx, staffId))) throw new ClockInRequiredError();
}
