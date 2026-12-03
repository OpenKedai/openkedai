import { type AnyEvent, type Event, isKnownEventType, type StaffEvent } from "../events";
import { compareIds, uniqueById } from "../events/merge";
import { localDate, type Period } from "../report/sales";

/** A clock-in or clock-out: from a clock event, or added by a correction. */
export type ClockPunch = {
  /** The event that recorded it. */
  eventId: string;
  kind: "in" | "out";
  /** When, with the UTC offset it was written with. */
  at: string;
  deviceId: string;
  /** Who recorded it: whoever was signed in, or the owner or manager who corrected it. */
  by: string;
  /** Set when an owner or manager added it. */
  correction?: { reason: string };
};

/** A clock time an owner or manager took out, with who did it and why. */
export type RemovedPunch = ClockPunch & {
  removedBy: { eventId: string; by: string; at: string; reason: string };
};

/**
 * - `complete`: clocked in and out;
 * - `open`: clocked in, not out yet, and not longer than the longest session so far;
 * - `missing_out`: clocked in, never out (never filled in: an owner or manager corrects it);
 * - `missing_in`: clocked out with no clock-in before it.
 */
export type SessionStatus = "complete" | "open" | "missing_out" | "missing_in";

export type AttendanceSession = {
  staffId: string;
  /** The local date it started on (of its clock-out when the clock-in is missing). */
  date: string;
  in?: ClockPunch;
  out?: ClockPunch;
  status: SessionStatus;
  /** Whole minutes from clock-in to clock-out, rounded down; 0 unless complete. */
  minutes: number;
  /** Extra presses folded into it: clocked in again while in, or out again soon after. */
  repeats: ClockPunch[];
};

export type AttendanceDay = {
  staffId: string;
  date: string;
  /** Complete sessions' minutes. */
  minutes: number;
  sessions: AttendanceSession[];
  /** Sessions missing a clock-in or clock-out. */
  problems: number;
  /** Whether a session is still open. */
  open: boolean;
};

export type Attendance = {
  /** By staff member, then by time. */
  sessions: AttendanceSession[];
  days: AttendanceDay[];
  removed: RemovedPunch[];
  /** Corrections that can't apply, by event id; they change nothing. */
  conflicts: { eventId: string; reason: string }[];
};

export type AttendanceOptions = {
  /** Now: tells a session still open from one missing its clock-out. */
  asOf: string;
  /**
   * The longest a session can run (default 16 hours): a clock-in later than this after an open
   * one starts a new session, and the open one is missing its clock-out.
   */
  maxSessionMinutes?: number;
  /** Only sessions (and removed times) on these local dates. */
  period?: Period;
};

const MINUTE = 60_000;
export const MAX_SESSION_MINUTES = 16 * 60;

type Punch = ClockPunch & { staffId: string; time: number };
type Correction = Event<"staff.attendance_corrected">;

/**
 * Attendance from clock events and corrections (ADR 0034). Pure: the same events in any order,
 * with copies, give the same result. Each staff member's clock times are sorted by time (then
 * event id), after corrections add and remove theirs, and paired: a run of clock-ins followed by
 * a run of clock-outs makes one session, from the first clock-in to the last clock-out, as long
 * as it is no longer than `maxSessionMinutes`.
 */
export function attendance(
  events: readonly (AnyEvent | Event)[],
  options: AttendanceOptions,
): Attendance {
  const max = (options.maxSessionMinutes ?? MAX_SESSION_MINUTES) * MINUTE;
  const staffEvents = uniqueById(events)
    .filter((event): event is StaffEvent => isStaffEvent(event))
    .sort((a, b) => compareIds(a.id, b.id));
  const conflicts: Attendance["conflicts"] = [];
  const punches = new Map<string, Punch>();
  const removals: Correction[] = [];

  for (const event of staffEvents) {
    if (event.type !== "staff.attendance_corrected") {
      const kind = event.type === "staff.clocked_in" ? "in" : "out";
      punches.set(event.id, punch(event, kind, event.occurredAt));
      continue;
    }
    const problem = correctionProblem(event);
    if (problem) {
      conflicts.push({ eventId: event.id, reason: problem });
      continue;
    }
    const { add } = event.payload;
    if (add) {
      const added = punch(event, add.kind, add.at);
      punches.set(event.id, { ...added, correction: { reason: event.payload.reason } });
    }
    if (event.payload.remove !== undefined) removals.push(event);
  }

  const removed = new Map<string, RemovedPunch>();
  for (const correction of removals) {
    const target = punches.get(correction.payload.remove as string);
    if (!target || target.staffId !== correction.payload.staffMemberId) {
      conflicts.push({
        eventId: correction.id,
        reason: `No clock time ${correction.payload.remove} to remove for this staff member`,
      });
      continue;
    }
    if (removed.has(target.eventId)) continue;
    const { staffId: _, time: __, ...shown } = target;
    removed.set(target.eventId, {
      ...shown,
      removedBy: {
        eventId: correction.id,
        by: correction.staffId,
        at: correction.occurredAt,
        reason: correction.payload.reason,
      },
    });
  }

  const asOf = Date.parse(options.asOf);
  const kept = [...punches.values()]
    .filter((candidate) => !removed.has(candidate.eventId))
    .sort(
      (a, b) =>
        compareText(a.staffId, b.staffId) || a.time - b.time || compareIds(a.eventId, b.eventId),
    );
  const inPeriod = (date: string) =>
    !options.period || (date >= options.period.from && date <= options.period.to);
  const sessions = pair(kept, max, asOf).filter((session) => inPeriod(session.date));

  return {
    sessions,
    days: daysOf(sessions),
    removed: [...removed.values()]
      .filter((target) => inPeriod(localDate(target.at)))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || compareIds(a.eventId, b.eventId)),
    conflicts: conflicts.sort((a, b) => compareIds(a.eventId, b.eventId)),
  };
}

/** The session a staff member is clocked in to now, if any. */
export function clockedIn(result: Attendance, staffId: string): AttendanceSession | undefined {
  return result.sessions.find(
    (session) => session.staffId === staffId && session.status === "open",
  );
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isStaffEvent(event: AnyEvent | Event): boolean {
  return event.type.startsWith("staff.") && isKnownEventType(event.type);
}

function punch(event: StaffEvent, kind: "in" | "out", at: string): Punch {
  return {
    eventId: event.id,
    kind,
    at,
    deviceId: event.deviceId,
    by: event.staffId,
    staffId: event.payload.staffMemberId,
    time: Date.parse(at),
  };
}

function correctionProblem({ id, payload }: Correction): string | undefined {
  if (!payload.add && payload.remove === undefined) {
    return "A correction must add or remove a clock time";
  }
  if (payload.reason.trim() === "") return "A correction needs a reason";
  if (payload.add && Number.isNaN(Date.parse(payload.add.at))) {
    return "The clock time isn't a valid time";
  }
  if (payload.remove === id) return "A correction can't remove itself";
  return undefined;
}

type Building = { staffId: string; in?: Punch; out?: Punch; repeats: Punch[] };

/** Pairs each staff member's clock times, already sorted by staff member and time. */
function pair(punches: readonly Punch[], max: number, asOf: number): AttendanceSession[] {
  const built: Building[] = [];
  let current: Building | undefined;
  for (const next of punches) {
    if (current?.staffId !== next.staffId) current = undefined;
    const anchor = current?.in ?? current?.out;
    const near = current !== undefined && anchor !== undefined && next.time - anchor.time <= max;
    if (next.kind === "in" && near && current?.in && !current.out) {
      current.repeats.push(next);
    } else if (next.kind === "out" && near && current) {
      if (current.out) current.repeats.push(current.out);
      current.out = next;
    } else {
      current = { staffId: next.staffId, [next.kind]: next, repeats: [] };
      built.push(current);
    }
  }
  return built.map((session) => finish(session, max, asOf));
}

function finish(session: Building, max: number, asOf: number): AttendanceSession {
  const { in: start, out: end } = session;
  const status: SessionStatus =
    start && end
      ? "complete"
      : !start
        ? "missing_in"
        : asOf - start.time <= max
          ? "open"
          : "missing_out";
  const elapsed = start && end ? end.time - start.time : 0;
  return {
    staffId: session.staffId,
    date: localDate(((start ?? end) as Punch).at),
    ...(start && { in: shown(start) }),
    ...(end && { out: shown(end) }),
    status,
    minutes: (elapsed - (elapsed % MINUTE)) / MINUTE,
    repeats: session.repeats.map(shown),
  };
}

function shown({ staffId: _, time: __, ...punch }: Punch): ClockPunch {
  return punch;
}

function daysOf(sessions: readonly AttendanceSession[]): AttendanceDay[] {
  const days = new Map<string, AttendanceDay>();
  for (const session of sessions) {
    const key = `${session.staffId}\u0000${session.date}`;
    const day = days.get(key) ?? {
      staffId: session.staffId,
      date: session.date,
      minutes: 0,
      sessions: [],
      problems: 0,
      open: false,
    };
    days.set(key, {
      ...day,
      minutes: day.minutes + session.minutes,
      sessions: [...day.sessions, session],
      problems:
        day.problems +
        (session.status === "missing_in" || session.status === "missing_out" ? 1 : 0),
      open: day.open || session.status === "open",
    });
  }
  // In the sessions' order: by staff member, then by time.
  return [...days.values()];
}
