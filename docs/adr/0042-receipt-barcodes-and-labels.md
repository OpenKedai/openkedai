# 0042. Receipt barcodes, shop-made barcodes and labels

- Status: Accepted
- Date: 2026-12-02

## Context

Two retail needs follow M15 (ADR 0038), both printed on the receipt printer a device already has
(ADR 0016):

- **Finding a sale from its receipt.** A customer brings back goods with a receipt; today staff
  find the order in a list of the last 24 hours. Scanning the receipt should open it, to refund
  (owners and managers, ADR 0025) or reprint (anyone).
- **Labels.** Goods without a maker's barcode (a bakery's bread, repacked rice, a hardware shop's
  loose screws) need a code to scan and a shelf label with the price. The shop makes the code
  itself, and prints labels on the receipt printer: one item, several copies, a category, or what
  changed since the last print.

Facts from the code shape the decisions:

- A receipt number is `<outlet code>-<device code>-<count>` (`KL1-T2-0042`), and a split bill's
  part adds `/2`. **The count starts again each day** on each device (`nextReceiptNumber`), so a
  number alone names a sale only with its date. The outlet code can be edited later; the device
  code (`T1`, `T2`, …) is given once, by setup or by the hub at pairing, and never reused (removed
  devices keep their row).
- Every `order.closed` and `order.part_closed` carries the receipt number, and its time carries
  the device's local date (`2026-12-02T14:03:11.000+08:00`). Devices on a hub hold every device's
  events (they pull from the start), so a sale paid at another till is on this one once both have
  synced.
- Scanned text goes through core's `normalizeCode`, which keeps any printable ASCII as a possible
  product code (Code 128, a shop's own numbers), so no text is a product code "by nature": a
  receipt code needs its own pattern, kept out of product codes.
- Barcodes are synced rows whose id is `<outletId>:<code>`; the first device to reach the hub
  wins a code, and archived rows stay (ADR 0038). The retail sample goods already use EAN-13 codes
  `0400000000015` to `0400000000046`, in GS1's restricted-circulation range 040–049.
- Scale labels (M15b) will use EAN-13 prefixes 20–29. The two ranges must never meet.
- Printers differ (ADR 0016): QR codes print as images by default and natively as an option;
  58 mm printers have 384 dots, 80 mm ones 576 (512 on some).

## Decision

**The receipt code: Code 128, `R` and 18 digits.**
- Layout: `R`, a format digit (`1`), the device's number (3 digits, `T2` → `002`), the receipt's
  local date (`YYMMDD`), the day's count (5 digits), the part (2 digits, `00` for a whole order)
  and a GS1 check digit over the 17 digits before it. `KL1-T2-0042/2` paid on 2 December 2026 is
  `R100226120200042020`.
- The outlet code is left out: it can change, it may hold characters Code 128 can't carry, and a
  hub serves one outlet per shop. The date is in, because counts start again daily.
- Code 128 because every scanner and `expo-camera` read it by default, and the digits pack two
  to a symbol: 156 modules, which fits a 58 mm printer at 2 dots a module (352 of 384 dots) and an
  80 mm one at 3. EAN-13 was considered (simplest for printers): its 12 digits can't hold a date,
  a count, a till and a part. GS1's prefix 980 ("refund receipts") was rejected for the same
  reason.
- `R` tells it from a product code on sight; it is read in either case (a scanner with Caps Lock
  on sends `r`). A receipt code is checked **before** any product lookup, everywhere a scan
  arrives. `normalizeCode` refuses the pattern as a product barcode or SKU (a new reason,
  `reserved`), so no product can own a receipt's code. An older app could still save one; the
  scan finds the receipt first.
- A device without a `T` number up to 999, a count past 99,999 or a part past 99 prints no code:
  the number is still printed, and typing it still finds the sale.
- The code is built in core from the receipt number and the receipt's issue time
  (`receiptCodeFor`), so a reprint on another device prints the same code.

**How it prints.**
- Each printer's profile gains `barcode: "image" | "native"`, like `qr`. **Image** (the default)
  draws the bars into a raster printed with `GS v 0`, which every printer takes; **native** sends
  `GS k` (Code 128, EAN-13, EAN-8), sharper and faster where the printer has it. The bars are
  whole dots wide, so an image is as crisp as the native command. The profile's dots decide the
  module width: 3 dots if it fits, else 2; under 2 the code isn't printed.
- On a receipt it sits centred after the tax summary, before the e-invoice QR and the footer,
  8 mm high, with the receipt number under it as text (not the code's digits). Bills to check
  before paying have no number and no code.
- **A device setting, on by default:** Settings → Printers → "Barcode on receipts". It is a
  local setting like "Print receipts automatically", so it needs no catalog column (an outlet
  column would make older hubs refuse the outlet row, ADR 0035). A shop that wants it off turns
  it off on each till.

**Finding the sale.**
- Scanning a receipt code (camera, keyboard scanner, or typed into the register's search) opens
  that sale's receipt on screen, on the part it names. From there **Print** is for everyone and
  **Refund** for owners and managers, as today.
- The device looks in its own event store only: the closes on the code's date whose receipt
  number ends with `-T<n>-<count>` (a new `EventStore.receiptOrderIds`). No hub call: reprinting
  is printing an order, which never waits on the network.
- **Not found:** the screen says which receipt it was (till, date, number) and why it may be
  missing: on a hub, "paid at till T3 and not on this till yet: sync and scan again", with
  **Sync now**; without one, "not a sale of this shop". Nothing else happens.
- **Typing instead:** the Orders screen's Paid tab gets a search by receipt number: `42`,
  `0042`, `T2-0042`, `KL1-T2-0042/2`, or a receipt code. It searches the last 90 days, newest
  first, and lists each match with its date and total; a scanned code finds any date.

**Shop-made barcodes: EAN-13 in 040–049, a segment per device.**
- A generated code is `04`, a three-digit **segment**, a seven-digit **count** and the check digit.
  The segment is the device's number (`T2` → `002`); segment `000` belongs to the hub (the back
  office) and to the sample goods setup makes. Each device draws only from its own segment, so two
  offline devices can never make the same code, and nothing has to be reserved from the hub.
- The next count is one past the highest code of the segment among the outlet's barcode rows,
  archived ones included, skipping any code already present (a shop's older in-store labels may
  use this range). No separate counter: the rows are the counter, and they sync.
- Codes are made when an item is saved with **Generate** (POS product form, back office item
  form; owners and managers, as editing items is), never just for printing, so a printed label's
  code always belongs to an item.
- Scale barcodes (20–29, M15b) and generated codes (040–049) can't meet. A device numbered above
  999 can't generate; the back office can.
- A device wiped with codes it never synced, then paired again under its old number, could make
  those codes again. Resetting a device with unsynced data is already planned to be refused;
  the docs say to sync before reinstalling.

**Labels on the receipt printer.**
- From the POS, because printers belong to devices. Any staff member can print labels (as anyone
  can reprint); only owners and managers can generate codes for items without one, and an item
  with no code prints its label without bars.
- What to print: one item (found by search or scan, from its product form too), a category, or
  **the items changed since this device last printed labels** (a product's or its barcodes'
  change time after a local "labels printed at" time, which a printed batch moves on). Copies 1 to
  99 each. Jobs of at most 10 labels, so a jam reprints little.
- A label on continuous paper: the name (wrapped, bold, Chinese per the printer's profile, ADR
  0021), the price in double size, a tax line, the barcode (EAN-13 or EAN-8 natively or as an
  image; any other code as Code 128 when it fits the paper, else no bars), its digits, and the
  SKU. Labels are separated by the cutter where the printer has one, else by a dashed line.
- **The price** is the shelf price for one, from core (`shelfPrice`): as entered with
  tax-inclusive pricing, with tax added once (rounded as a one-line bill would be) with exclusive
  pricing, in the pricing of the channel the device's register opens on (`retail` on a shop
  register, `takeaway` on a café register). The tax line says "Incl. SST" when the item has a tax
  rate above zero, nothing otherwise. Service charge is never on a label. Money is formatted by
  the money module only.
- Room for weighed items (M15b): a label carries an optional unit, printed as a price per unit
  ("RM12.90 / kg"). Room for stock (M16): nothing on labels.

**Not decided here:** quantity entry ("3", then scan) and the price check change no data and
nothing hard to reverse; they are described in the user docs ([retail.md](../retail.md)).

## Consequences

- Receipts get about 12 mm longer by default; a café that doesn't want it turns it off per till.
- A receipt from before this change has no code; typing its number finds it.
- Lookups read the event log by type and date (an index exists), so a scan stays quick however
  old the sale.
- A receipt code prints the till's number, the date and the day's count, which the receipt already
  shows in words. Nothing else is in it.
- Each device has ten million codes in its segment, and a shop up to 999 tills. Changing the
  layout later needs a new format digit (receipts) or a new prefix (generated codes); both are
  checked by pattern, so old labels and receipts keep working.
- The `reserved` reason is a change to ADR 0038's normalisation: a product code that looks like a
  receipt code is refused on save and import.
