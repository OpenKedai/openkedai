# Staff hours and sales by staff

OpenKedai records when staff clock in and out, and who sold each item, so you can give your
accountant or payroll software the hours each person worked and what each person sold. It
doesn't work out pay: rates, overtime, EPF and SOCSO stay with your payroll.

Both work offline, like selling: a device keeps clock times and sales until it can reach the
[hub](hub.md).

> Status: alpha.

## Clocking in and out

- **On the PIN pad.** Tap **Clock in or out**, then enter your PIN. You are clocked in, or out
  if you were in, without signing in to the till. The pad says which, and at what time.
- **On the till.** Tap your name at the end of the register's top bar: **Hours** shows **In
  since 09:02** while you are clocked in. It opens the Hours screen, where you clock in or out
  and see who worked on a day.


![The Hours screen on the counter tablet: Aminah clocked in since 07:48 with a Clock out button, and each person's clock times for the day with Fix](images/en/pos-hours.jpg)

Clocking in has nothing to do with shifts: a shift is a device's cash drawer, and hours are a
person's. A cashier can clock out while the shift stays open for the next person.

To have staff clock in before they sell on a device, turn on **Settings → Staff → Staff clock in
before selling on this device**. It is off by default. When it's on, the till asks whoever is
signed in to clock in before adding items, with a button to do it there.

## Missing and wrong times

A time someone forgot is never filled in by itself. A clock-in with no clock-out for 16 hours
shows **No clock-out**, and a clock-out with nothing before it shows **No clock-in**. Neither
counts any hours until it is fixed. Pressing twice, or clocking in on two devices, counts once.

Owners and managers fix times on the POS under **Hours → Fix**, or in the back office under
**Staff hours → Fix**:

- type the right time to add a missing clock-in or clock-out, or to move a wrong one;
- or remove a time that shouldn't be there.

Every fix needs a reason. It is kept as a new record with who made it and why; the original
time is never changed, and the back office lists removed times with their reasons.

Hours are whole minutes from clock-in to clock-out. A session counts on the day it started, so a
night shift that ends after midnight belongs to the evening it began.

## Who sold an item

Each item counts for the staff member who added it. To credit someone else, for example the
colleague who served the customer, tap the item in the order and choose them under **Sold by**.
A cashier can change this on items they added; owners and managers on any item. It changes no
price, tax or total, and it can only change while the order is open. Moving items to another
table keeps who sold them.

## In the back office

- **Staff hours** shows each person's sessions and hours by day for any period, what's missing,
  and **Download hours (CSV)**: one row per session with the clock-in, clock-out, minutes and
  hours to two decimal places (8.50 for 8 hours 30 minutes), and whether it was corrected.


![The back office's Staff hours for the last 7 days: each person's clock-ins and clock-outs by day, the ones still in, and their hours](images/en/office-staff-hours.jpg)
- **Reports → Sales by staff** shows, for each person, orders, items, discounts, refunds, and
  sales with and without SST. **Sales by staff** under the exports downloads it as a CSV.

How sales by staff adds up:

- an item counts on the day its order was paid, after its discounts;
- a discount on the whole bill is shared across its items in proportion to their amounts;
- a refund comes off whoever sold the refunded item, on the day it was given;
- service charge isn't counted for anyone.

The totals match the sales report.

A device on its own (single-device mode) shows hours under **Hours** and can fix them there; the
reports and CSV files need a hub.
