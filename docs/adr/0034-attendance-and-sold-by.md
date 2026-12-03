# 0034. Staff hours and sold by

- Status: Accepted
- Date: 2026-10-29

## Context

Shops pay staff by the hour and some pay commission on sales. Payroll may come later; for now
they need two things to hand to an accountant or payroll software: the hours each person worked,
and what each person sold. Both have to be recorded on the POS, offline, like everything else.

A shift (ADR 0017) belongs to a device's cash drawer, not a person: one cashier may open it and
another close it, and waiters on phones never open one. So hours can't come from shifts.

## Decision

**Attendance is events** (ADR 0004), independent of shifts:
- `staff.clocked_in` and `staff.clocked_out`, with `{ staffMemberId }`: whose attendance it is.
  The envelope's `staffId` is who recorded it (whoever is signed in, or the person themselves on
  the PIN pad). They carry no `orderId`.
- `staff.attendance_corrected`, with `{ staffMemberId, add?: { kind, at }, remove?, reason }`:
  an owner or manager adds a missed clock time, removes a wrong one (by the id of the event that
  recorded it, a clock event or an earlier correction's addition), or both at once to move one.
  A reason is required. Clock events are never edited; the envelope's `staffId` says who
  corrected. On the POS only owners and managers may; in the back office, every account is one.
- The back office writes its corrections on the hub, under the device id `back-office`, which
  has no row in the shop's devices. Devices get them like any other event.

**The projection** (`attendance()` in core) is pure: the same events in any order, with copies,
give the same result.
- Corrections add their times and remove the ones they name; a correction that can't apply
  (nothing to add or remove, a blank reason, a time that isn't one, a time of someone else, or a
  time that doesn't exist) is kept as a conflict and changes nothing.
- Each person's times are sorted by time, then event id, and paired: a run of clock-ins followed
  by a run of clock-outs is one session, from the first clock-in to the last clock-out, as long
  as it is no longer than 16 hours. Pressing twice, or on two devices, folds into the session.
- A session missing its clock-out (a clock-in more than 16 hours ago, or followed by another
  clock-in more than 16 hours later) or its clock-in is flagged and counts no minutes. It is
  never filled in: an owner or manager corrects it. A clock-in less than 16 hours ago is open.
- Minutes are whole, rounded down per session. A session counts on the local date it started on
  (the date in its clock-in, written with the device's offset, as sales reports use), so a night
  shift past midnight is one session on the day it began.

**Sold by** is an optional `soldBy` (a staff id) on `order.item_added`, `order.item_changed` and
moved lines. A line is credited to `soldBy`, else to whoever added it. The POS writes `soldBy`
only when it differs: when someone changes it on the line, or when a line moves (the sale stays
with its seller, not the mover). Owners and managers may change it on any line; other staff only
on lines they added, so a cashier can credit the colleague who served the customer but can't take
a colleague's sale. Only open orders can change, like any line.

**Sales by staff** (`salesByStaff()` in core) takes each line's figures from the order's bill,
so bill discounts are already shared across lines with `allocate` (to the sen, the odd sen to the
largest line) and the rows add up to the sales report. Voided and moved lines don't count. A
refund comes off whoever sold the refunded line, on the day it was given; refunds from before
refunds had lines count the lines they name, or the whole order, in full. Service charge isn't
credited to anyone. Each row has the net sales with and without SST.

**Settings (ADR 0014):** each device can require staff to clock in before adding items (off by
default), like the device's shift setting. The 16 hours is an option of the projection; it isn't
a shop setting yet.

**Across versions (ADR 0030):** these are informational additions. The new event types and
`soldBy` change no total, tax, payment, refund, shift cash or receipt, so there is no
`HUB_API_VERSION` step and the schema version stays 1. Own events are parsed strictly; others are
read with `readEvent`, so a release without this keeps them and passes them on. As ADR 0030 says,
devices on `v0.1.0-rc.1` still read strictly and would stop syncing at the first one: this must
not reach a shop until every device has moved off rc.1.

## Consequences

- Hours and sales by staff are reports and CSV exports, computed from events, never stored.
  Payroll itself (rates, overtime, EPF and SOCSO) is out of scope.
- Hours are as good as the device clocks. A wrong clock shows as a wrong time, fixed like any
  other.
- The back office's corrections are written with the browser's UTC offset; owners outside
  Malaysia's offset should correct on the POS.
- Who sold a line can't change after the order is paid; a later change for commission would need
  the reducer to accept it on a closed order.
- Plugins see the new events in their feed like any other (ADR 0018).
