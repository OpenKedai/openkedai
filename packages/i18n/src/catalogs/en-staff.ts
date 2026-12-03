/**
 * English messages for staff hours (clocking in and out) and sales by staff (ADR 0034), on the
 * POS and in the back office. Part of the `en` catalog, kept apart so each file stays short.
 */
export const enStaff = {
  "login.clock": "Clock in or out",
  "login.clockTitle": "Enter your PIN to clock in or out",
  "login.signIn": "Sign in instead",
  "login.clockedIn": "{name} clocked in at {time}.",
  "login.clockedOut": "{name} clocked out at {time}.",

  "register.clockIn": "Clock in",
  "register.clockedIn": "In since {time}",

  "attendance.title": "Hours",
  "attendance.in": "{name}, you're clocked in since {time}.",
  "attendance.out": "{name}, you're not clocked in.",
  "attendance.clockIn": "Clock in",
  "attendance.clockOut": "Clock out",
  "attendance.required": "Clock in to start selling on this device.",
  "attendance.previous": "Previous day",
  "attendance.next": "Next day",
  "attendance.empty": "Nobody clocked in on this day.",
  "attendance.duration": "{hours} h {minutes} min",
  "attendance.status.open": "Clocked in",
  "attendance.status.missing_out": "No clock-out",
  "attendance.status.missing_in": "No clock-in",
  "attendance.fix": "Fix",
  "attendance.time": "Time (HH:MM)",
  "attendance.reason": "Reason",
  "attendance.save": "Save",
  "attendance.badTime": "Enter a time like 17:30.",
  "attendance.corrected": "Corrected by {name}: {reason}",
  "attendance.fixHint":
    "Times staff missed are never filled in by themselves. Add the right time, or remove a wrong one; the change is kept with your name and reason.",

  "settings.clockInRequired": "Staff clock in before selling on this device",
  "settings.clockInRequiredHint":
    "Staff clock in and out on the PIN pad or the Hours screen. Hours and sales by staff are in the back office.",

  "item.soldBy": "Sold by",
  "item.soldByLocked": "Only an owner or manager can change who sold a line someone else added.",
  "cart.soldBy": "Sold by {name}",

  "office.nav.attendance": "Staff hours",
  "office.attendance.title": "Staff hours",
  "office.attendance.intro":
    "Clock-ins and clock-outs from the POS, by staff member and day. Missing times are flagged, never guessed: fix them here.",
  "office.attendance.date": "Date",
  "office.attendance.times": "Times",
  "office.attendance.hours": "Hours",
  "office.attendance.total": "Total",
  "office.attendance.open": "still in",
  "office.attendance.missingIn": "no clock-in",
  "office.attendance.missingOut": "no clock-out",
  "office.attendance.empty": "No clock-ins in this period.",
  "office.attendance.export": "Download hours (CSV)",
  "office.attendance.fix": "Fix",
  "office.attendance.fixTitle": "Fix {name}'s hours on {date}",
  "office.attendance.addIn": "Clock-in",
  "office.attendance.addOut": "Clock-out",
  "office.attendance.remove": "Remove {time}",
  "office.attendance.time": "Time",
  "office.attendance.reason": "Reason",
  "office.attendance.corrected": "corrected",
  "office.attendance.removed": "Removed clock times",
  "office.attendance.removedBy": "{time}, removed by {name}: {reason}",
  "office.attendance.newTime": "Add a missed clock time",
  "office.attendance.member": "Staff member",
  "office.attendance.kind": "Clock-in or clock-out",
  "office.attendance.note":
    "Hours are whole minutes from clock-in to clock-out, counted on the day the session started.",

  "office.reports.byStaff": "Sales by staff",
  "office.reports.staffNote":
    "Each line counts for the staff member who sold it: whoever added it, unless changed on the POS. Bill discounts are shared across lines; refunds come off whoever sold the refunded line. Service charge isn't counted.",
  "office.reports.staff": "Staff",
  "office.reports.refunded": "Refunded",
  "office.reports.staffSales": "Sales",
  "office.reports.salesExTax": "Sales excl. SST",
  "office.reports.export.staff": "Sales by staff",
} as const;
