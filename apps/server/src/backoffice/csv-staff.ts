import {
  type Attendance,
  type ClockPunch,
  type CountryPack,
  formatDecimal,
  type Money,
  type StaffSales,
} from "@openkedai/core";
import { csv, type Names } from "./csv";

/**
 * Hours for payroll (ADR 0034): one row per session, with whole minutes and decimal hours (to
 * the hundredth), and what's missing. A session missing a time counts no minutes until it is
 * corrected; the status column says so.
 */
export function attendanceCsv(result: Attendance, names: Names): string {
  const time = (punch: ClockPunch | undefined) => punch?.at ?? "";
  const corrected = (punch: ClockPunch | undefined) => punch?.correction !== undefined;
  return csv(
    [
      "date",
      "staff",
      "staff_id",
      "clock_in",
      "clock_out",
      "minutes",
      "hours",
      "status",
      "corrected",
      "clock_in_device",
      "clock_out_device",
    ],
    result.sessions.map((session) => [
      session.date,
      names.staff[session.staffId] ?? session.staffId,
      session.staffId,
      time(session.in),
      time(session.out),
      session.minutes,
      decimalHours(session.minutes),
      session.status,
      corrected(session.in) || corrected(session.out) ? "yes" : "no",
      device(session.in, names),
      device(session.out, names),
    ]),
  );
}

/** Minutes as hours to two places, e.g. 510 → `8.50`, 20 → `0.33`; whole numbers only. */
export function decimalHours(minutes: number): string {
  const hundredths = Math.round((minutes * 100) / 60);
  return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, "0")}`;
}

function device(punch: ClockPunch | undefined, names: Names): string {
  if (!punch) return "";
  return names.devices[punch.deviceId] ?? punch.deviceId;
}

/** Sales by staff member for commission (ADR 0034): one row each, amounts as decimals. */
export function staffSalesCsv(
  rows: readonly StaffSales[],
  names: Names,
  pack: Pick<CountryPack, "currency">,
): string {
  const money = (amount: Money) => formatDecimal(amount, pack.currency.minorUnits);
  return csv(
    [
      "staff",
      "staff_id",
      "orders",
      "quantity",
      "amount",
      "discount",
      "net",
      "tax",
      "refunded_quantity",
      "refunded",
      "refunded_tax",
      "sales",
      "sales_excl_tax",
    ],
    rows.map((row) => [
      names.staff[row.staffId] ?? row.staffId,
      row.staffId,
      row.orders,
      row.quantity,
      money(row.amount),
      money(row.discount),
      money(row.net),
      money(row.tax),
      row.refundedQuantity,
      money(row.refunded),
      money(row.refundedTax),
      money(row.sales),
      money(row.salesExTax),
    ]),
  );
}
