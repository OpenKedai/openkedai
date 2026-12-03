import { describe, expect, it } from "vitest";
import type { AnyEvent, Event, EventPayloads, StaffEventType } from "../events";
import { ev, open } from "../order/events.testkit";
import { attendance, clockedIn } from "./attendance";

const day = "2026-11-02";
const time = (hhmm: string, date = day) => `${date}T${hhmm}:00+08:00`;

let seq = 0;
function staffEvent<T extends StaffEventType>(
  id: string,
  type: T,
  payload: EventPayloads[T],
  occurredAt: string,
  extra: { staffId?: string; deviceId?: string } = {},
): Event {
  seq += 1;
  return {
    id,
    type,
    schemaVersion: 1,
    tenantId: "t1",
    outletId: "kl1",
    deviceId: extra.deviceId ?? "dev-1",
    staffId: extra.staffId ?? "ali",
    deviceSeq: seq,
    occurredAt,
    payload,
  } as Event;
}

const clockIn = (id: string, at: string, who = "ali", device?: string) =>
  staffEvent(id, "staff.clocked_in", { staffMemberId: who }, at, {
    staffId: who,
    ...(device && { deviceId: device }),
  });
const clockOut = (id: string, at: string, who = "ali", device?: string) =>
  staffEvent(id, "staff.clocked_out", { staffMemberId: who }, at, {
    staffId: who,
    ...(device && { deviceId: device }),
  });
const correct = (
  id: string,
  payload: Partial<EventPayloads["staff.attendance_corrected"]>,
  at = time("23:00"),
) =>
  staffEvent(
    id,
    "staff.attendance_corrected",
    { staffMemberId: "ali", reason: "Forgot", ...payload },
    at,
    { staffId: "boss" },
  );

const asOf = time("23:59");

describe("attendance (ADR 0034)", () => {
  it("pairs a clock-in with the next clock-out, in whole minutes rounded down", () => {
    const result = attendance(
      [clockIn("e1", time("09:00")), clockOut("e2", "2026-11-02T17:30:59+08:00")],
      {
        asOf,
      },
    );
    expect(result.sessions).toEqual([
      {
        staffId: "ali",
        date: day,
        in: { eventId: "e1", kind: "in", at: time("09:00"), deviceId: "dev-1", by: "ali" },
        out: {
          eventId: "e2",
          kind: "out",
          at: "2026-11-02T17:30:59+08:00",
          deviceId: "dev-1",
          by: "ali",
        },
        status: "complete",
        minutes: 510,
        repeats: [],
      },
    ]);
    expect(result.days).toEqual([
      {
        staffId: "ali",
        date: day,
        minutes: 510,
        sessions: result.sessions,
        problems: 0,
        open: false,
      },
    ]);
    expect(result.removed).toEqual([]);
    expect(result.conflicts).toEqual([]);
  });

  it("gives the same result for the same events in any order, with copies", () => {
    const events = [
      clockIn("e1", time("09:00")),
      clockOut("e2", time("12:00")),
      clockIn("e3", time("13:00"), "ali", "phone"),
      clockOut("e4", time("18:00")),
      clockIn("e5", time("10:00"), "siti"),
      correct("e6", { add: { kind: "out", at: time("19:00") }, staffMemberId: "siti" }),
      correct("e7", { remove: "e2", add: { kind: "out", at: time("12:30") } }),
    ];
    const expected = attendance(events, { asOf });
    const shuffled = [events[6], events[3], events[0], events[5], events[2], events[1], events[4]];
    const copies = [...shuffled, ...events.slice(0, 3)] as AnyEvent[];
    expect(attendance(copies, { asOf })).toEqual(expected);
    expect(expected.days.map((d) => [d.staffId, d.minutes])).toEqual([
      ["ali", 210 + 300],
      ["siti", 540],
    ]);
  });

  it("keeps breaks as separate sessions on the same day", () => {
    const result = attendance(
      [
        clockIn("e1", time("09:00")),
        clockOut("e2", time("12:00")),
        clockIn("e3", time("13:00")),
        clockOut("e4", time("18:00")),
      ],
      { asOf },
    );
    expect(result.sessions.map((s) => s.minutes)).toEqual([180, 300]);
    expect(result.days).toHaveLength(1);
    expect(result.days[0]?.minutes).toBe(480);
  });

  it("flags a missing clock-out and never fills it in", () => {
    const result = attendance(
      [
        clockIn("e1", time("09:00")),
        clockIn("e2", time("09:00", "2026-11-03")),
        clockOut("e3", time("17:00", "2026-11-03")),
      ],
      { asOf: time("23:00", "2026-11-03") },
    );
    expect(result.sessions.map((s) => [s.date, s.status, s.minutes, s.out?.at])).toEqual([
      [day, "missing_out", 0, undefined],
      ["2026-11-03", "complete", 0 + 480, time("17:00", "2026-11-03")],
    ]);
    expect(result.days.map((d) => [d.date, d.minutes, d.problems])).toEqual([
      [day, 0, 1],
      ["2026-11-03", 480, 0],
    ]);
  });

  it("tells a session still open from one that has gone past the longest session", () => {
    const events = [clockIn("e1", time("09:00"))];
    const now = attendance(events, { asOf: time("12:00") });
    expect(now.sessions[0]?.status).toBe("open");
    expect(now.days[0]).toMatchObject({ open: true, problems: 0, minutes: 0 });
    expect(clockedIn(now, "ali")?.in?.eventId).toBe("e1");
    expect(clockedIn(now, "siti")).toBeUndefined();

    const tomorrow = attendance(events, { asOf: time("01:01", "2026-11-03") });
    expect(tomorrow.sessions[0]?.status).toBe("missing_out");
    expect(clockedIn(tomorrow, "ali")).toBeUndefined();

    const shorter = attendance(events, { asOf: time("12:00"), maxSessionMinutes: 120 });
    expect(shorter.sessions[0]?.status).toBe("missing_out");
  });

  it("flags a clock-out with no clock-in before it", () => {
    const result = attendance([clockOut("e1", time("17:00"))], { asOf });
    expect(result.sessions).toMatchObject([{ status: "missing_in", minutes: 0, date: day }]);
    expect(result.sessions[0]?.in).toBeUndefined();
    expect(result.days[0]?.problems).toBe(1);
  });

  it("folds repeated presses into one session: the first clock-in, the last clock-out", () => {
    const result = attendance(
      [
        clockIn("e1", time("09:00")),
        clockIn("e2", time("09:01"), "ali", "phone"),
        clockOut("e3", time("17:00")),
        clockOut("e4", time("17:05"), "ali", "phone"),
        clockOut("e5", time("17:06")),
      ],
      { asOf },
    );
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({ minutes: 486, status: "complete" });
    expect(result.sessions[0]?.in?.eventId).toBe("e1");
    expect(result.sessions[0]?.out?.eventId).toBe("e5");
    expect(result.sessions[0]?.repeats.map((p) => p.eventId)).toEqual(["e2", "e3", "e4"]);
  });

  it("joins repeated clock-outs with no clock-in into one session missing its clock-in", () => {
    const result = attendance([clockOut("e1", time("17:00")), clockOut("e2", time("17:02"))], {
      asOf,
    });
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({ status: "missing_in" });
    expect(result.sessions[0]?.out?.eventId).toBe("e2");
  });

  it("counts a session over midnight on the day it started, comparing times across offsets", () => {
    const result = attendance(
      [clockIn("e1", time("22:00")), clockOut("e2", "2026-11-02T18:00:00Z")],
      { asOf: time("12:00", "2026-11-03") },
    );
    expect(result.sessions[0]).toMatchObject({ date: day, minutes: 240, status: "complete" });
  });

  it("orders punches at the same moment by event id", () => {
    const result = attendance([clockOut("e2", time("09:00")), clockIn("e1", time("09:00"))], {
      asOf,
    });
    expect(result.sessions).toMatchObject([{ status: "complete", minutes: 0 }]);
  });

  it("adds a missed clock time, and records who corrected it and why", () => {
    const result = attendance(
      [
        clockIn("e1", time("09:00")),
        correct("c1", { add: { kind: "out", at: time("17:00") }, reason: "Forgot to clock out" }),
      ],
      { asOf: time("12:00", "2026-11-05") },
    );
    expect(result.sessions[0]).toMatchObject({ status: "complete", minutes: 480 });
    expect(result.sessions[0]?.out).toEqual({
      eventId: "c1",
      kind: "out",
      at: time("17:00"),
      deviceId: "dev-1",
      by: "boss",
      correction: { reason: "Forgot to clock out" },
    });
  });

  it("removes a wrong clock time, or moves it with a remove and an add", () => {
    const events = [clockIn("e1", time("07:00")), clockOut("e2", time("17:00"))];
    const moved = attendance(
      [...events, correct("c1", { remove: "e1", add: { kind: "in", at: time("09:00") } })],
      { asOf },
    );
    expect(moved.sessions).toMatchObject([{ minutes: 480, in: { eventId: "c1" } }]);
    expect(moved.removed).toEqual([
      {
        eventId: "e1",
        kind: "in",
        at: time("07:00"),
        deviceId: "dev-1",
        by: "ali",
        removedBy: { eventId: "c1", by: "boss", at: time("23:00"), reason: "Forgot" },
      },
    ]);

    // A later correction can take back what an earlier one added.
    const undone = attendance(
      [
        ...events,
        correct("c1", { remove: "e1", add: { kind: "in", at: time("09:00") } }),
        correct("c2", { remove: "c1" }),
      ],
      { asOf },
    );
    expect(undone.sessions).toMatchObject([{ status: "missing_in" }]);
    expect(undone.removed.map((p) => p.eventId)).toEqual(["e1", "c1"]);

    // Two corrections removing the same time: the first (by id) is the one listed.
    const twice = attendance(
      [...events, correct("c2", { remove: "e1" }), correct("c1", { remove: "e1" })],
      { asOf },
    );
    expect(twice.removed).toMatchObject([{ eventId: "e1", removedBy: { eventId: "c1" } }]);
    expect(twice.conflicts).toEqual([]);
  });

  it("lists removed times by time, then by event id", () => {
    const result = attendance(
      [
        clockIn("e2", time("09:00")),
        clockIn("e1", time("09:00"), "ali", "phone"),
        correct("c1", { remove: "e2" }),
        correct("c2", { remove: "e1" }),
      ],
      { asOf },
    );
    expect(result.removed.map((p) => p.eventId)).toEqual(["e1", "e2"]);
    expect(result.sessions).toEqual([]);
  });

  it("keeps corrections that can't apply as conflicts, changing nothing", () => {
    const events = [clockIn("e1", time("09:00")), clockIn("s1", time("09:00"), "siti")];
    const result = attendance(
      [
        ...events,
        correct("c1", {}),
        correct("c2", { reason: " ", add: { kind: "out", at: time("17:00") } }),
        correct("c3", { remove: "nope" }),
        correct("c4", { remove: "s1" }),
        correct("c5", { remove: "c5", add: { kind: "out", at: time("17:00") } }),
        correct("c6", { add: { kind: "out", at: "not a time" } }),
        correct("c7", { remove: "c3" }),
      ],
      { asOf: time("12:00") },
    );
    expect(result.conflicts).toEqual([
      { eventId: "c1", reason: "A correction must add or remove a clock time" },
      { eventId: "c2", reason: "A correction needs a reason" },
      { eventId: "c3", reason: "No clock time nope to remove for this staff member" },
      { eventId: "c4", reason: "No clock time s1 to remove for this staff member" },
      { eventId: "c5", reason: "A correction can't remove itself" },
      { eventId: "c6", reason: "The clock time isn't a valid time" },
      { eventId: "c7", reason: "No clock time c3 to remove for this staff member" },
    ]);
    expect(result.sessions.map((s) => [s.staffId, s.status])).toEqual([
      ["ali", "open"],
      ["siti", "open"],
    ]);
    expect(result.removed).toEqual([]);
  });

  it("keeps to the period's days, by the day each session started", () => {
    const result = attendance(
      [
        clockIn("e1", time("09:00", "2026-11-01")),
        correct("c1", { remove: "e1" }),
        clockIn("e2", time("22:00", "2026-11-01")),
        clockOut("e3", time("02:00", "2026-11-02")),
        clockIn("e4", time("09:00")),
        clockOut("e5", time("17:00")),
      ],
      { asOf, period: { from: day, to: day } },
    );
    expect(result.sessions.map((s) => s.in?.eventId)).toEqual(["e4"]);
    expect(result.days.map((d) => d.date)).toEqual([day]);
    expect(result.removed).toEqual([]);
  });

  it("reads only attendance events", () => {
    const other = [
      open("o1"),
      ev("o2", "order.closed", { receiptNumber: "R1" }),
      { ...clockIn("x1", time("08:00")), type: "staff.break_started" } as unknown as AnyEvent,
    ];
    const result = attendance([...other, clockIn("e1", time("09:00"))] as AnyEvent[], {
      asOf: time("10:00"),
    });
    expect(result.sessions.map((s) => s.in?.eventId)).toEqual(["e1"]);
  });
});
