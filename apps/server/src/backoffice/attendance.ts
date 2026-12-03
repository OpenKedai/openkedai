import {
  type Attendance,
  attendance,
  type EventPayloads,
  type Period,
  STAFF_EVENT_TYPES,
  type StaffSales,
  salesByStaff,
} from "@openkedai/core";
import { schema } from "@openkedai/db";
import { eq } from "drizzle-orm";
import type { Tenant } from "../tenants";
import type { Office } from "./context";
import { BACK_OFFICE_DEVICE_ID, writeOfficeEvents } from "./office-events";
import { ordersIn } from "./reports";

export { BACK_OFFICE_DEVICE_ID };

/** Staff hours over a period (ADR 0034), read from the day before for sessions over midnight. */
export async function attendanceFor(
  tenant: Tenant,
  period: Period,
  asOf: Date,
): Promise<Attendance> {
  const before = new Date(`${period.from}T12:00:00Z`);
  before.setUTCDate(before.getUTCDate() - 1);
  const events = await tenant.events.ofTypes(STAFF_EVENT_TYPES, before.toISOString().slice(0, 10));
  return attendance(events, { asOf: asOf.toISOString(), period });
}

/** Sales by staff member over a period (ADR 0034), from the same orders as the sales report. */
export async function staffSalesFor(tenant: Tenant, period: Period): Promise<StaffSales[]> {
  return salesByStaff(await ordersIn(tenant, period), period);
}

export type Correction = EventPayloads["staff.attendance_corrected"];

/** Why a correction can't be saved. */
export type CorrectionProblem = "server.staff.notFound" | "server.invalidRequest";

/**
 * An owner or manager corrects attendance from the back office: the hub writes the event itself,
 * under the staff member they sign in as, and devices get it like any other event. The time to
 * remove must be one of that staff member's clock times.
 */
export async function correctAttendance(
  office: Pick<Office, "live" | "kernel" | "now">,
  tenant: Tenant,
  staffId: string,
  correction: Correction,
): Promise<CorrectionProblem | undefined> {
  const [member] = await tenant.db
    .select({ id: schema.staff.id })
    .from(schema.staff)
    .where(eq(schema.staff.id, correction.staffMemberId));
  if (!member) return "server.staff.notFound";
  if (correction.remove !== undefined && !(await isClockTimeOf(tenant, correction))) {
    return "server.invalidRequest";
  }
  await writeOfficeEvents(office, tenant, staffId, (create, meta) => [
    create("staff.attendance_corrected", correction, meta),
  ]);
  return undefined;
}

/** Whether the event to remove recorded a clock time for the same staff member. */
async function isClockTimeOf(tenant: Tenant, correction: Correction): Promise<boolean> {
  const target = await tenant.events.get(correction.remove as string);
  if (!target || !STAFF_EVENT_TYPES.includes(target.type as (typeof STAFF_EVENT_TYPES)[number])) {
    return false;
  }
  const payload = target.payload as Partial<Correction>;
  const recordsTime = target.type !== "staff.attendance_corrected" || payload.add !== undefined;
  return recordsTime && payload.staffMemberId === correction.staffMemberId;
}
