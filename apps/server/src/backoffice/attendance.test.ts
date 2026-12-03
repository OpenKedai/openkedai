import { type Event, type EventPayloads, type EventType, sen } from "@openkedai/core";
import { createStaff, listStaff } from "@openkedai/db";
import { createEventFactory } from "@openkedai/events";
import { afterEach, describe, expect, it } from "vitest";
import { startHub } from "../hub/hub.testkit";
import type { Tenant } from "../tenants";
import { BACK_OFFICE_DEVICE_ID } from "./attendance";
import { browser, wizard } from "./backoffice.testkit";
import { decimalHours } from "./csv-staff";

type Hub = Awaited<ReturnType<typeof startHub>>;
const hubs: Hub[] = [];
afterEach(async () => {
  for (const hub of hubs.splice(0)) await hub.app.close();
});

const day = "2025-03-03";
const time = (hhmm: string) => `${day}T${hhmm}:00.000+08:00`;
const period = `from=${day}&to=${day}`;

/** A shop with an owner signed in, two cashiers, and a device that writes events straight in. */
async function shop() {
  const h = await startHub();
  hubs.push(h);
  const owner = browser(h.url);
  expect((await owner.post("/api/setup", wizard())).status).toBe(200);
  const [tenant] = (await h.tenants.list()) as [Tenant];
  const scope = { tenantId: tenant.id, outletId: tenant.outletId };
  const siti = await createStaff(tenant.db, scope, { name: "Siti", role: "cashier", pin: "2222" });
  const ali = await createStaff(tenant.db, scope, { name: "Ali", role: "cashier", pin: "3333" });
  const aminah = (await listStaff(tenant.db, scope)).find((m) => m.name === "Aminah");
  let seq = 0;
  let clock = new Date(time("09:00"));
  const create = createEventFactory({
    ...scope,
    deviceId: "dev-1",
    nextDeviceSeq: () => ++seq,
    now: () => clock,
  });
  const write = async <T extends EventType>(
    at: string,
    type: T,
    payload: EventPayloads[T],
    meta: { staffId: string; orderId?: string },
  ) => {
    clock = new Date(at);
    const event = create(type, payload, meta);
    await tenant.events.append([event as Event]);
    return event;
  };
  return { h, owner, tenant, siti, ali, aminah: aminah?.id as string, write };
}

describe("staff hours in the back office (ADR 0034)", () => {
  it("reports hours, takes corrections and exports them for payroll", async () => {
    const { owner, tenant, siti, ali, aminah, write } = await shop();
    const sitiIn = await write(
      time("09:00"),
      "staff.clocked_in",
      { staffMemberId: siti.id },
      { staffId: siti.id },
    );
    const sitiOut = await write(
      time("17:30"),
      "staff.clocked_out",
      { staffMemberId: siti.id },
      { staffId: siti.id },
    );
    const wrong = await write(
      time("10:00"),
      "staff.clocked_in",
      { staffMemberId: ali.id },
      { staffId: siti.id },
    );

    const before = (await owner.get(`/api/admin/reports/attendance?${period}`)).json;
    expect(before.names.staff[siti.id]).toBe("Siti");
    expect(
      before.attendance.days.map((d: { staffId: string; minutes: number; problems: number }) => [
        d.staffId,
        d.minutes,
        d.problems,
      ]),
    ).toEqual([
      [siti.id, 510, 0],
      [ali.id, 0, 1],
    ]);

    // Ali forgot to clock out, and clocked in at 10:00 when he started at 10:30.
    const out = { kind: "out", at: time("18:00") };
    expect(
      (
        await owner.post("/api/admin/attendance/corrections", {
          staffMemberId: ali.id,
          add: out,
          reason: " Forgot to clock out ",
        })
      ).json,
    ).toEqual({ saved: true });
    const moved = await owner.post("/api/admin/attendance/corrections", {
      staffMemberId: ali.id,
      remove: wrong.id,
      add: { kind: "in", at: time("10:30") },
      reason: "Started late",
    });
    expect(moved.status).toBe(200);

    const after = (await owner.get(`/api/admin/reports/attendance?${period}`)).json.attendance;
    expect(after.sessions[1]).toMatchObject({
      staffId: ali.id,
      status: "complete",
      minutes: 450,
      out: {
        by: aminah,
        deviceId: BACK_OFFICE_DEVICE_ID,
        correction: { reason: "Forgot to clock out" },
      },
    });
    expect(after.removed).toMatchObject([{ eventId: wrong.id, removedBy: { by: aminah } }]);
    // Written as events, so devices get them like any other.
    const stored = await tenant.events.ofTypes(["staff.attendance_corrected"], "");
    expect(stored.map((event) => [event.deviceId, event.deviceSeq])).toEqual([
      [BACK_OFFICE_DEVICE_ID, 1],
      [BACK_OFFICE_DEVICE_ID, 2],
    ]);

    const csv = await owner.get(`/api/admin/export/attendance.csv?${period}`);
    expect(csv.headers.get("content-disposition")).toContain(
      `openkedai-attendance-${day}-to-${day}.csv`,
    );
    const rows = csv.text.replace(/^﻿/, "").trim().split("\r\n");
    expect(rows[0]).toBe(
      "date,staff,staff_id,clock_in,clock_out,minutes,hours,status,corrected,clock_in_device,clock_out_device",
    );
    expect(rows[1]).toBe(
      `${day},Siti,${siti.id},${sitiIn.occurredAt},${sitiOut.occurredAt},510,8.50,complete,no,dev-1,dev-1`,
    );
    expect(rows[2]).toBe(
      `${day},Ali,${ali.id},${time("10:30")},${time("18:00")},450,7.50,complete,yes,${BACK_OFFICE_DEVICE_ID},${BACK_OFFICE_DEVICE_ID}`,
    );
  });

  it("refuses corrections that can't apply", async () => {
    const { h, owner, siti, ali, write } = await shop();
    const sitiIn = await write(
      time("09:00"),
      "staff.clocked_in",
      { staffMemberId: siti.id },
      { staffId: siti.id },
    );
    const post = (body: object) => owner.post("/api/admin/attendance/corrections", body);
    const add = { kind: "in", at: time("09:00") };
    expect((await post({ staffMemberId: "nobody", add, reason: "x" })).status).toBe(404);
    expect((await post({ staffMemberId: ali.id, remove: sitiIn.id, reason: "x" })).status).toBe(
      400,
    );
    expect((await post({ staffMemberId: ali.id, remove: "missing", reason: "x" })).status).toBe(
      400,
    );
    expect((await post({ staffMemberId: ali.id, reason: "x" })).status).toBe(400);
    expect((await post({ staffMemberId: ali.id, add, reason: " " })).status).toBe(400);
    expect(
      (await post({ staffMemberId: ali.id, add: { kind: "in", at: "09:00" }, reason: "x" })).status,
    ).toBe(400);
    const stranger = browser(h.url);
    expect(
      (
        await stranger.post("/api/admin/attendance/corrections", {
          staffMemberId: ali.id,
          add,
          reason: "x",
        })
      ).status,
    ).toBe(401);
    expect((await stranger.get(`/api/admin/reports/attendance?${period}`)).status).toBe(401);
    expect((await owner.get("/api/admin/reports/attendance?from=x")).status).toBe(400);
  });

  it("reports and exports sales by staff, and keeps the order exports", async () => {
    const { owner, siti, ali, aminah, write } = await shop();
    const order = { staffId: aminah, orderId: "o1" };
    await write(
      time("12:00"),
      "order.opened",
      {
        channel: "takeaway",
        pricing: "exclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      },
      order,
    );
    const item = (lineId: string, unitPrice: number, soldBy?: string) => ({
      lineId,
      productId: `p-${lineId}`,
      name: `Item ${lineId}`,
      unitPrice: sen(unitPrice),
      quantity: 1,
      modifiers: [],
      tax: { code: "SR6", kind: "standard" as const, rateBasisPoints: 600 },
      serviceCharge: false,
      ...(soldBy && { soldBy }),
    });
    await write(time("12:00"), "order.item_added", item("l1", 1000, siti.id), order);
    await write(time("12:00"), "order.item_added", item("l2", 500, ali.id), order);
    await write(
      time("12:01"),
      "order.payment_recorded",
      { paymentId: "p1", method: "card", amount: sen(1590), rounding: sen(0) },
      order,
    );
    await write(time("12:01"), "order.closed", { receiptNumber: "KL1-T1-0001" }, order);

    const report = (await owner.get(`/api/admin/reports/staff-sales?${period}`)).json;
    expect(
      report.staff.map((r: { staffId: string; sales: number }) => [r.staffId, r.sales]),
    ).toEqual([
      [siti.id, 1000],
      [ali.id, 500],
    ]);
    expect(report.currency.symbol).toBe("RM");

    const csv = await owner.get(`/api/admin/export/staff-sales.csv?${period}`);
    const rows = csv.text.replace(/^﻿/, "").trim().split("\r\n");
    expect(rows[1]).toBe(`Siti,${siti.id},1,1,10.00,0.00,10.00,0.60,0,0.00,0.00,10.00,10.00`);
    expect((await owner.get(`/api/admin/export/orders.csv?${period}`)).text).toContain(
      "KL1-T1-0001",
    );
    expect((await owner.get(`/api/admin/export/staff-sales.csv?from=x`)).status).toBe(400);
    expect((await owner.get(`/api/admin/export/attendance.csv?from=x`)).status).toBe(400);
    expect((await owner.get(`/api/admin/reports/staff-sales?from=x`)).status).toBe(400);
  });
});

describe("decimalHours", () => {
  it("gives hours to the hundredth from whole minutes", () => {
    expect([0, 20, 30, 59, 510, 601].map(decimalHours)).toEqual([
      "0.00",
      "0.33",
      "0.50",
      "0.98",
      "8.50",
      "10.02",
    ]);
  });
});
