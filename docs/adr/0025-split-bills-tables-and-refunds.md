# 0025. Split bills, tables and refunds by line

- Status: Accepted
- Date: 2026-10-28

## Context

Restaurants split a table's bill between guests, move dishes between tables, join tables, and
need to see which tables are free, eating, waiting for the bill or just paid. Every number on a
split receipt has to be right for SST, and the parts have to add up to the bill to the sen. Later,
MyInvois credit and refund notes need refunds broken down by line and tax code. All of it has to
work offline on every device, from events (ADR 0004), with the conflict rules of ADR 0015.

## Decision

**A split is part of one order, not a set of new orders.**
- `order.split_set` records how the bill is split; `null` puts it back together. There are three
  kinds:
  - **by items:** each part takes units of lines. A shared item is split in equal shares. Splitting
    by seat is an items split built from the seats chosen for items; items without a seat are
    shared by every seat.
  - **equal:** every part pays the same, to the sen.
  - **by amount:** every part but the last pays a fixed amount; the last pays the rest.
- **The bill is computed once, as before (tax once per code per bill).** The parts are shares of
  it, computed by `orderParts()` in `packages/core`:
  - **Items:** each line's tax and service charge, as allocated on the bill, and its discount and
    taxable amount, are divided between the parts that hold units of it, by those units.
  - **Equal and amount:** the part totals come first. The bill's taxable amount and tax per code,
    and its service charge, are then divided in the same proportion, part by part.
  - Both use the largest remainder method (`apportion()` in the money module).
  - So the parts always add up exactly to the bill, per code. A property test checks this over
    random orders and splits.
  - A part can cost a sen more or less than the same items billed on their own would. This is the
    chosen default; fixture vectors S1–S7 show it, and the maintainer confirmed them.
- **Each part pays on its own:**
  - Payments name their `partId`.
  - Cash rounding applies per part, only when that part is paid in cash.
  - A part paid in full gets `order.part_closed` and its own receipt. Its number is the order's
    receipt number plus the part number, e.g. `KL1-T2-0042/2`. The order's number comes from the
    first part paid.
  - The order closes with its last part.
- **Changing a split bill:**
  - A change to the bill (items, quantities, voids, discounts, service charge, moves) undoes the
    split while nothing is paid; staff split again.
  - Once a part is paid, such a change is a conflict and doesn't apply: printed receipts stay
    true.
  - A split can be made, changed or removed only while the order has no payments.
- **Reports count a split order once:**
  - its sales where it closed (with its last part, ADR 0017);
  - each part's payments, and their rounding, where they were taken.

**Moving items and tables.**
- **Moving items** writes two events together, one on each order:
  - `order.items_moved_out` on the source: whole lines are marked moved, part of a line lowers its
    quantity;
  - `order.items_moved_in` on the target: the lines arrive with new ids. They keep their price
    snapshot, tax, seat, note, a percentage discount (an amount discount stays with what's left of
    the line) and whether the kitchen has them.
- **Joining tables:** every item moves to the other order, then the emptied one gets
  `order.cancelled` with `mergedInto`. An open order with no items and no payments can also be
  cancelled on its own.
- **Moving an order to another table** is `order.table_set`.
- Items can't leave an order with payments.
- **If the source half of a move conflicts** (the other device paid the order or voided the line
  at the same moment), the conflict is recorded on the source and the items appear on both orders,
  visible for staff to fix. Accepted as rare.
- **The kitchen gets a ticket** saying "MOVED FROM Table 5" for moved items it already had.

**The floor plan.**
- **Areas and tables are versioned catalog rows** (`areas`, `dining_tables`), synced like the menu.
  They're edited in the back office or on a device, in single-device mode and with a hub.
- Table names are unique per outlet. Tables are tiles in a grid per area; free positioning on a
  canvas can come later.
- **Orders keep the table's name as it was** (`tableNumber`) and its id (`tableId`). An order typed
  with a table name and no id matches the table of that name.
- **A table's status is computed from events**, not stored (`tableStates()` in core):
  - **free**;
  - **ordering:** an order is open;
  - **bill printed:** every open order's bill was printed (`order.bill_printed`), and hasn't
    changed since: an item added, voided or moved in, or a discount, clears it, so the table
    shows ordering again and staff print a fresh bill (amended 2026-10-28, after testing on
    devices; the maintainer's call);
  - **paid:** its latest order is closed and the table isn't marked free yet
    (`order.table_released`, which a closed order accepts as well as refunds).
- Time since seated is from the first open order. A paid table is free again after 12 hours by
  itself.
- **Live on every device:** the hub already pushes every event, so a status change shows on the
  other devices within a second (tested with two devices and a real hub).

**Refunds by line and tax code.**
- `order.refunded` gains `lines`: for each line, the units refunded and their share of what was
  paid for them after discounts (`net`), their tax and their service charge. It also gains
  `rounding` for cash refunds.
- `refundLines()` in core computes the lines:
  - a line's units take their share of what is left of it, so a line's refunds add up exactly to
    the sale;
  - `refundTaxes()` gives the tax per code, for credit and refund notes later.
- The reducer refuses more units than were sold.
- The old amount-only refund stays valid, but the POS no longer creates it.
- Refunds are made on the POS by owners and managers, from a receipt, while a shift is open (like
  payments).

**Required order fields before the kitchen.** When a plugin's required order field is still
empty and a kitchen ticket is about to print (hold, charge or send), the POS asks for it first.
The ticket then carries it.

**Events.**
- **New:** `order.split_set`, `order.part_closed`, `order.items_moved_out`,
  `order.items_moved_in`, `order.table_set`, `order.bill_printed`, `order.cancelled`,
  `order.table_released`.
- **New optional fields:**
  - `tableId` on `order.opened`;
  - `seat` on `order.item_added` and `order.item_changed` (0 clears it);
  - `partId` on `order.payment_recorded`;
  - `lines` and `rounding` on `order.refunded`.
- **No schema version bump:** no release or pilot has stored events yet. The same reasoning was
  used in ADR 0017.

## Consequences

- Split receipts and the bill agree to the sen, per tax code, and cash rounding never leaks into
  card parts.
- Paid parts can't be changed; a mistake on a paid part is put right with a refund.
- Reports and Z-reports need no special case: a split order is one sale with several payments.
- Moving items can, rarely, leave duplicates after a conflict on two devices; the conflict is
  recorded and the items are visible on both orders.
- Refunds already carry what MyInvois credit and refund notes need (M14), so no migration of
  history will be needed.
- The device keeps no table state of its own: table status comes from orders, so it is the same
  on every device and survives restarts.
