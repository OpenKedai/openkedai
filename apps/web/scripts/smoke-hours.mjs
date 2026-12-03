import { monotonicFactory } from "ulid";

/**
 * Staff hours in the back office smoke test (ADR 0034): the device clocks two staff members in
 * (one out again), the Staff hours page shows them, the owner adds the missing clock-out, and the
 * CSV for payroll has both sessions. Sales by staff is on the Reports page.
 */
export async function hoursFlow({ page, device, call, nav, shot, problems, firstSeq }) {
  const staff = await page.evaluate(async () => (await fetch("/api/admin/staff")).json());
  const idOf = (name) => staff.staff.find((member) => member.name === name)?.id;
  const ali = idOf("Ali");
  const aminah = idOf("Aminah");
  const ulid = monotonicFactory();
  // Every time below is on one day, before now: the fix puts the clock-out on the session's day,
  // so a clock-in that fell on the previous day (just after midnight) made the fix land before it.
  const anchor = hoursAnchor(Date.now());
  let seq = firstSeq;
  const clock = (type, who, hoursAgo) => ({
    id: ulid(),
    type,
    schemaVersion: 1,
    tenantId: device.tenantId,
    outletId: device.outletId,
    deviceId: device.deviceId,
    staffId: who,
    deviceSeq: ++seq,
    occurredAt: localTime(anchor - hoursAgo * 3_600_000),
    payload: { staffMemberId: who },
  });
  const pushed = await call(
    "POST",
    "/api/events",
    {
      events: [
        clock("staff.clocked_in", ali, 3),
        clock("staff.clocked_in", aminah, 2),
        clock("staff.clocked_out", ali, 1),
      ],
    },
    device.deviceToken,
  );
  if (pushed.inserted !== 3) problems.push(`clock events not stored: ${JSON.stringify(pushed)}`);

  await nav("Staff hours");
  await page.getByRole("heading", { name: "Ali" }).waitFor();
  await page.getByText("still in").waitFor();
  await shot("10b-hours");

  // Aminah forgot to clock out: the owner adds it.
  await page
    .locator("section", { has: page.getByRole("heading", { name: "Aminah" }) })
    .getByRole("button", { name: "Fix" })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Time").fill(localTime(anchor).slice(11, 16));
  await dialog.getByLabel("Reason").fill("Forgot to clock out");
  await shot("10c-hours-fix");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByText("corrected").waitFor();
  if ((await page.getByText("still in").count()) > 0) problems.push("still in after the fix");
  await shot("10d-hours-fixed");

  const today = localTime(Date.now()).slice(0, 10);
  const week = new Date(Date.now() - 6 * 86_400_000).toLocaleDateString("en-CA");
  const csv = await page.evaluate(
    async (path) => (await fetch(path)).text(),
    `/api/admin/export/attendance.csv?from=${week}&to=${today}`,
  );
  const rows = csv.trim().split("\r\n");
  if (rows.length !== 3 || !csv.includes("Ali") || !csv.includes(",yes,"))
    problems.push(`hours CSV is wrong:\n${csv}`);
}

/**
 * The time the flow's clock-out is fixed at: now, or, in the first four hours of the day, 23:30
 * the evening before. The clock-ins are three and two hours earlier, so all of them fall on one
 * day, before now, and Aminah's session is still open (under 16 hours old).
 */
export function hoursAnchor(now) {
  const date = new Date(now);
  if (date.getHours() >= 4) return now;
  date.setHours(0, 0, 0, 0);
  return date.getTime() - 30 * 60_000;
}

/** A moment (ms) in this machine's time with its offset, as a device writes times. */
export function localTime(at) {
  const offset = -new Date(at).getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const local = new Date(at + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${sign}${pad(offset / 60)}:${pad(offset % 60)}`;
}
