import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { salesByStaff, sellerOf } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { createStaff, findStaffByPin, loadCatalog, type StaffMember } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  attendanceOn,
  ClockInRequiredError,
  clock,
  clockByPin,
  clockInRequired,
  clockTime,
  correctAttendance,
  hoursAndMinutes,
  localDay,
  NotAllowedError,
  openSession,
  setClockInRequired,
  timeAfter,
  timeOn,
  toggleClock,
} from "./attendance";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { moveItemsToNewOrder } from "./moves";
import { addItem, getOrder, listOpenOrders, openOrder, openOrderWithItem, pay } from "./orders";
import { setUp } from "./setup";
import { setShiftsRequired } from "./shifts";
import { canChangeSoldBy, changeLine, setSoldBy } from "./sold-by";

const dir = mkdtempSync(join(tmpdir(), "openkedai-attendance-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let open: OpenDatabase;
let ctx: PosContext;
let owner: StaffMember;
let ali: StaffMember;
let siti: StaffMember;
let file = 0;
let now = new Date(2026, 10, 2, 9, 0);

beforeEach(async () => {
  open = await openDatabase(join(dir, `attendance-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Kedai Kopi Aminah",
    ownerName: "Aminah",
    pin: "1234",
    taxRegistrationNumber: null,
    sampleMenu: true,
  });
  now = new Date(2026, 10, 2, 9, 0);
  const loaded = await loadPosContext(open.db, open.events, malaysia, () => now);
  if (!loaded) throw new Error("not set up");
  ctx = loaded;
  owner = (await findStaffByPin(open.db, scopeOf(ctx), "1234")) as StaffMember;
  ali = await createStaff(open.db, scopeOf(ctx), { name: "Ali", role: "cashier", pin: "1111" });
  siti = await createStaff(open.db, scopeOf(ctx), { name: "Siti", role: "cashier", pin: "2222" });
});
afterEach(() => open.close());

const at = (hours: number, minutes = 0) => {
  now = new Date(2026, 10, 2, hours, minutes);
};

describe("clocking in and out (ADR 0034)", () => {
  it("toggles a staff member in and out from the PIN pad, and adds up the day", async () => {
    expect(await openSession(ctx, ali.id)).toBeUndefined();
    expect((await toggleClock(ctx, ali)).kind).toBe("in");
    expect((await openSession(ctx, ali.id))?.in?.by).toBe(ali.id);
    at(17, 30);
    expect((await toggleClock(ctx, ali)).kind).toBe("out");
    expect(await openSession(ctx, ali.id)).toBeUndefined();

    const day = await attendanceOn(ctx, localDay(ctx));
    expect(day.days).toMatchObject([{ staffId: ali.id, minutes: 510, problems: 0 }]);
  });

  it("clocks whoever the PIN belongs to, without signing in", async () => {
    expect(await clockByPin(ctx, "9999")).toBeUndefined();
    const clocked = await clockByPin(ctx, "2222");
    expect(clocked).toMatchObject({ member: { id: siti.id }, kind: "in" });
    expect(clockTime(clocked?.at as string)).toBe("09:00");
    at(17, 45);
    expect((await clockByPin(ctx, "2222"))?.kind).toBe("out");
    const day = await attendanceOn(ctx, localDay(ctx));
    expect(hoursAndMinutes(day.days[0]?.minutes as number)).toEqual({ hours: 8, minutes: 45 });
  });

  it("lets whoever is signed in clock someone else, recording who did", async () => {
    await clock(ctx, owner.id, siti.id, "in");
    const session = await openSession(ctx, siti.id);
    expect(session?.in?.by).toBe(owner.id);
    expect(session?.staffId).toBe(siti.id);
  });

  it("turns an open session from yesterday into a missing clock-out, never filled in", async () => {
    await clock(ctx, ali.id, ali.id, "in");
    now = new Date(2026, 10, 3, 9, 0);
    expect(await openSession(ctx, ali.id)).toBeUndefined();
    const yesterday = await attendanceOn(ctx, "2026-11-02");
    expect(yesterday.sessions).toMatchObject([{ status: "missing_out", minutes: 0 }]);
  });

  it("lets owners and managers correct hours, with a reason", async () => {
    await clock(ctx, ali.id, ali.id, "in");
    const add = { kind: "out" as const, at: timeOn("2026-11-02", "17:00") as string };
    await expect(
      correctAttendance(ctx, ali, { staffMemberId: ali.id, add, reason: "Forgot" }),
    ).rejects.toThrow(NotAllowedError);
    await expect(
      correctAttendance(ctx, owner, { staffMemberId: ali.id, add, reason: " " }),
    ).rejects.toThrow("reason");
    await expect(
      correctAttendance(ctx, owner, { staffMemberId: ali.id, reason: "Nothing" }),
    ).rejects.toThrow("Add or remove");

    await correctAttendance(ctx, owner, { staffMemberId: ali.id, add, reason: " Forgot " });
    at(18);
    const day = await attendanceOn(ctx, "2026-11-02");
    expect(day.sessions).toMatchObject([
      { status: "complete", minutes: 480, out: { by: owner.id, correction: { reason: "Forgot" } } },
    ]);

    const wrong = day.sessions[0]?.in?.eventId as string;
    const moved = { kind: "in" as const, at: timeOn("2026-11-02", "09:30") as string };
    await correctAttendance(ctx, owner, {
      staffMemberId: ali.id,
      remove: wrong,
      add: moved,
      reason: "Clocked in early by mistake",
    });
    const fixed = await attendanceOn(ctx, "2026-11-02");
    expect(fixed.sessions[0]?.minutes).toBe(450);
    expect(fixed.removed.map((punch) => punch.eventId)).toEqual([wrong]);
  });

  it("reads local times typed on the device", () => {
    expect(timeOn("2026-11-02", "9:05")).toMatch(/^2026-11-02T09:05:00\.000[+-]\d{2}:\d{2}$/);
    expect(timeOn("2026-11-02", "1730")).toMatch(/^2026-11-02T17:30/);
    expect(timeOn("2026-11-02", "24:00")).toBeUndefined();
    expect(timeOn("2026-11-02", "later")).toBeUndefined();
    expect(timeOn("2 Nov", "09:00")).toBeUndefined();
    const started = timeOn("2026-11-02", "22:00") as string;
    expect(timeAfter(started, "23:30")).toMatch(/^2026-11-02T23:30/);
    expect(timeAfter(started, "02:00")).toMatch(/^2026-11-03T02:00/);
    expect(timeAfter(started, "nope")).toBeUndefined();
  });

  it("can require staff to clock in before selling, off by default", async () => {
    const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
    const product = catalog.products[0];
    if (!product) throw new Error("no products");
    const order = await openOrder(ctx, ali.id, { channel: "takeaway" });
    const choice = { product, modifiers: [], quantity: 1 };

    expect(await clockInRequired(ctx)).toBe(false);
    await addItem(ctx, ali.id, order.id, choice);

    await setClockInRequired(ctx, true);
    expect(await clockInRequired(ctx)).toBe(true);
    await expect(addItem(ctx, ali.id, order.id, choice)).rejects.toThrow(ClockInRequiredError);
    await toggleClock(ctx, ali);
    await addItem(ctx, ali.id, order.id, choice);
    expect((await getOrder(ctx, order.id)).lines).toHaveLength(2);

    await setClockInRequired(ctx, false);
    expect(await clockInRequired(ctx)).toBe(false);
  });

  it("opens no order for an item a staff member can't sell yet", async () => {
    // Found on an iPad: each refused first item left an empty open order behind.
    const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
    const product = catalog.products[0];
    if (!product) throw new Error("no products");
    const choice = { product, modifiers: [], quantity: 1 };
    await setClockInRequired(ctx, true);

    await expect(openOrderWithItem(ctx, ali.id, { channel: "takeaway" }, choice)).rejects.toThrow(
      ClockInRequiredError,
    );
    expect(await listOpenOrders(ctx)).toEqual([]);

    await toggleClock(ctx, ali);
    const order = await openOrderWithItem(ctx, ali.id, { channel: "takeaway" }, choice);
    expect(order.status).toBe("open");
    expect(order.lines).toHaveLength(1);
    expect((await listOpenOrders(ctx)).map((open) => open.id)).toEqual([order.id]);
  });
});

describe("sold by (ADR 0034)", () => {
  async function orderWithItem(by: StaffMember) {
    const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
    const product = catalog.products[0];
    if (!product) throw new Error("no products");
    const order = await openOrder(ctx, by.id, { channel: "takeaway" });
    return addItem(ctx, by.id, order.id, { product, modifiers: [], quantity: 1 });
  }

  it("credits the one who added a line, until someone allowed changes it", async () => {
    const order = await orderWithItem(ali);
    const line = order.lines[0];
    if (!line) throw new Error("no line");
    expect(sellerOf(line)).toBe(ali.id);
    expect(line.soldBy).toBeUndefined();

    expect(canChangeSoldBy(ali, line)).toBe(true);
    expect(canChangeSoldBy(siti, line)).toBe(false);
    expect(canChangeSoldBy(owner, line)).toBe(true);
    await expect(setSoldBy(ctx, siti, order, line.lineId, siti.id)).rejects.toThrow(
      NotAllowedError,
    );
    await expect(setSoldBy(ctx, ali, order, "nope", siti.id)).rejects.toThrow("not found");

    const changed = await setSoldBy(ctx, ali, order, line.lineId, siti.id);
    expect(changed.lines.map(sellerOf)).toEqual([siti.id]);
    // Nothing to write when it already says so.
    expect(await setSoldBy(ctx, owner, changed, line.lineId, siti.id)).toBe(changed);
  });

  it("changes quantity, seat and seller from the line sheet", async () => {
    const order = await orderWithItem(ali);
    const lineId = order.lines[0]?.lineId as string;
    const both = await changeLine(ctx, ali, order, lineId, { quantity: 2, soldBy: siti.id });
    expect(both.lines[0]).toMatchObject({ quantity: 2, soldBy: siti.id });
    const seller = await changeLine(ctx, owner, both, lineId, { soldBy: owner.id });
    expect(seller.lines.map(sellerOf)).toEqual([owner.id]);
    const seat = await changeLine(ctx, siti, seller, lineId, { seat: 2 });
    expect(seat.lines[0]).toMatchObject({ seat: 2, soldBy: owner.id });
    await expect(changeLine(ctx, siti, seat, lineId, { soldBy: siti.id })).rejects.toThrow(
      NotAllowedError,
    );
  });

  it("keeps the seller when the line moves, and counts it in sales by staff", async () => {
    const order = await orderWithItem(ali);
    const line = order.lines[0];
    if (!line) throw new Error("no line");
    const { to } = await moveItemsToNewOrder(ctx, owner.id, order.id, [
      { lineId: line.lineId, quantity: 1 },
    ]);
    expect(to.lines.map(sellerOf)).toEqual([ali.id]);

    const own = await moveItemsToNewOrder(ctx, ali.id, to.id, [
      { lineId: to.lines[0]?.lineId as string, quantity: 1 },
    ]);
    expect(own.to.lines[0]?.soldBy).toBeUndefined();
    expect(own.to.lines.map(sellerOf)).toEqual([ali.id]);

    await setShiftsRequired(ctx, false);
    const { order: closed } = await pay(ctx, owner.id, own.to.id, { method: "card" });
    const rows = salesByStaff([closed], { from: "2026-11-02", to: "2026-11-02" });
    expect(rows.map((row) => row.staffId)).toEqual([ali.id]);
  });
});
