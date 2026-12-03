# 0039. Items sold by weight or length, and scale labels

- Status: Accepted
- Date: 2026-12-02

## Context

M15b lets a shop sell by the kilogram, the litre or the metre: prawns at RM12.90/kg, fabric at
RM8.00/m, and pre-packed goods with a label printed by a shop scale. Today every quantity is a
whole number of units, checked as one in core (`lineAmount`), in the event schemas
(`z.number().int().min(1)`) and in every screen.

Facts from the code that shape the decisions:
- Every number that follows a line, from discounts, tax per code and service charge to splits
  and refunds, is computed from line *amounts*. Only `lineAmount` multiplies by the quantity.
- Splits by item (`order.split_set`), refunds by line (`order.refunded.lines`), moves
  (`order.items_moved_out`) and `order.item_changed` all carry an integer `quantity` or `units`,
  and core's apportioning (`apportion`, `refundLines`) works on any whole numbers.
- `units` and `of` in an items split are capped at 1,000 by the event schema.
- The consolidated e-invoice (ADR 0029) has one line per receipt series, day and tax code with
  quantity 1 and unit `C62`: it never sees a sale's own quantities. The pack already lists
  `KGM`, `LTR` and `MTR`.
- ADR 0038 left room in `lookupCode`'s result for a scale-label reader after the exact match, and
  stores EAN-13 codes starting 20–29 like any other.

The maintainer decided on 2026-12-02: M15b ships in the same release as M15, inside API version
2 (not a version 3), so shops update once; scale labels use EAN-13 prefixes 20 to 29; codes a
shop prints for its own products use the GS1 restricted prefixes 040 to 049, which must stay
ordinary product codes.

## Decision

**A measured quantity is a whole number of thousandths, with a unit.**
- Three units: `kg`, `l` and `m` (`MeasureUnit` in core). Every one is counted in thousandths:
  grams, millilitres, millimetres. One scale for all (`MEASURE_SCALE = 1000`), so no unit has a
  precision of its own to get wrong. No `g`, `ml` or `cm` units: a price per gram in whole sen
  is too coarse (RM0.03/g is RM30/kg), and a shop pricing per 100 g sets a price per kg.
- A product has `unit` (`null` for one sold by the piece, the default) and `tare` (thousandths
  of its unit, default 0). A measured product can't be open price, and the guest page never
  offers it (the guest can't weigh).
- The most on one line is 1,000,000 thousandths (1,000 kg, l or m), so `price × quantity` stays
  far inside safe integers.

**The line amount is rounded once, half up, in the money module.**
- `measuredAmount(unitPrice, thousandths)` = `unitPrice × thousandths ÷ 1000`, rounded half up
  to the sen, exact with BigInt like `percentOf`. `lineAmount` uses it for a measured line and
  `multiply` for any other. 0.346 kg × RM12.90/kg = 446.34 sen → RM4.46.
- Modifiers on a measured line are charged once for the line, whatever their `per` (a modifier
  "per unit" of a kilogram means nothing). The POS writes `per: "line"` for them; core applies
  the rule either way, so a replay never depends on it.
- Everything after the line amount is unchanged: line and bill discounts, tax once per code per
  bill, service charge, cash rounding. Weighed items need no new rounding rule.

**Events: one new optional field with an API version step, inside version 2.**
- `order.item_added` (and so each line of `order.items_moved_in`) gains `unit?: "kg" | "l" | "m"`.
  When present, `quantity` is thousandths of that unit; when absent, it is pieces, as before.
  That changes money, so under ADR 0030 it needs a version step. The step is the one M15 already
  takes: `HUB_API_VERSION` and `HUB_MIN_API_VERSION` stay **2**, and this decision supersedes ADR
  0038's sentence that moved M15b to version 3. Nothing has been released with version 2, so
  there is nothing to stay compatible with; any test device running a build of `main` from
  before M15b must be updated before it receives a weighed sale.
- A new field rather than a new event type: every later event about the line (`item_changed`,
  `items_moved_out`, `split_set`, `refunded`) keeps its integer `quantity` or `units`, read in
  the line's own unit, so none of them changes shape.
- `order.item_added` and `order.items_moved_in` are written at **schemaVersion 2**
  (`EVENT_SCHEMA_VERSIONS`), as `order.opened` already is. Readers accept 1 and 2. A version-1
  event has no `unit`, so every event stored by `v0.1.0-rc.2` and earlier replays exactly as
  before; a test replays a stored rc.2 log and compares every total.
- Two informational fields, which change no total:
  - `tare?: number`: the thousandths taken off the scale's reading at the till;
  - `scaleLabel?: { code: string; embedded: "price" | "weight"; estimatedQuantity?: number }`:
    the scale label the line was read from. `estimatedQuantity` (thousandths of the product's
    unit) is set on price labels of measured products, as `price ÷ price per unit`, half up,
    for stock (M16).
- `pnpm compat` keeps its break check against rc.2 ("expected break, API 1 → 2"). Its device
  contract gains a weighed sale, so the next release's test sells one across releases.

**What follows a measured line.**
- **Splits by item:** a measured line is one unit: one part takes it (`units: 1, of: 1`) or the
  parts share it equally (`units: 1, of: n`). Its thousandths are never split units: the cap of
  1,000 and the screens would break, and nobody splits a fish by the gram.
- **Refunds by line:** the refunded `quantity` is thousandths, so part of a weight can be given
  back; `refundLines` apportions as for pieces, and the last refund takes exactly what is left.
- **Moves:** the POS moves a measured line whole; core accepts any thousandths.
- **Scanning again** never adds to a measured line: each weighing is its own line.
- **Kitchen tickets and the kitchen display** print `0.850 kg Ikan siakap` instead of
  `1 x Ikan siakap`.
- **Receipts** print the name and amount, then an indented line `0.346 kg x RM12.90/kg`, on 32
  and 48 columns alike (23 to 29 characters). Unit symbols are SI symbols in every language
  (`kg`, `l`, `m`); screens name units through the i18n catalog.
- **Reports and CSVs:** products sold total pieces and thousandths separately (`unit` on the
  row); the lines export gains a `unit` column and writes `0.346` for a measured quantity. Sales
  by staff counts a measured line as one item.
- **MyInvois:** unchanged. Consolidated lines stay quantity 1 `C62`. When individual e-invoices
  come, a measured line maps to the pack's `KGM`, `LTR` or `MTR` with its quantity in three
  decimals.

**Weighing at the till.** Adding a measured product opens a weight sheet: the net weight typed in
the unit (`0.346`; a comma works as the decimal point), the product's tare taken off a gross
reading when ticked, and the amount shown live from core. A connected scale comes later: the
sheet takes an optional `ScaleSource` (`read(): Promise<{ gross, unit, stable }>`) and none
exists yet. Shelf labels ("RM12.90/kg") come from `formatUnitPrice` in core.

**Scale labels.**
- An outlet setting, `scaleBarcodes`: rules, empty (off) by default. Each rule has a prefix
  from `20` to `29`, what is embedded (`price` or `weight`), a layout and the value's decimals.
- A layout is 13 letters: `PP`, 1 to 6 `I` (item code), an optional `X` (a price check digit,
  read and ignored: the EAN-13 check digit already catches misreads), 4 to 6 `V` (the value),
  and `C` (the check digit). Presets: `PPIIIIIVVVVVC` (default), `PPIIIIXVVVVVC`,
  `PPIIIIIIVVVVC`. Price decimals 0–2 (default 2: sen), weight decimals 0–3 (default 3: grams).
- A product's `scaleCode` (the scale's PLU, 1 to 999,999) is what the item code matches, as a
  number, so `01234` finds 1234. It is a column, checked unique when saved like a SKU.
- Lookup order: the exact barcode, then the SKU, then the scale rules, then unknown. A shop's
  own code starting with 2 still finds its product first, and codes starting 040–049 never
  reach the scale reader, since rules only take prefixes 20–29.
- **Weight labels** add a measured line: the product's price per unit × the label's weight,
  rounded as above. A weight label for a product sold by the piece is refused in words.
- **Price labels** add a line of one at the label's price, not a weight: the label is what the
  customer saw and paid for, and dividing it by the price per unit would give a weight that
  multiplies back to a different sen. So when the two disagree, the label wins for price labels;
  for weight labels there is no embedded price, and the till's price per unit is the price.

## Consequences

- Weighed totals are the same on every device and the hub; new fixture vectors W1–W3 and WS1
  (proposed, to be confirmed by the maintainer) pin them.
- The M15 release now carries two changes to money behind one version step, and its notes
  still say the hub and every app are updated together, hub first.
- Every place that shows a quantity must ask whether the line is measured. A helper in core
  (`formatQuantity`) keeps the text the same everywhere; anything that multiplies or splits by
  quantity must go through core.
- A price label's line has no weight, so stock (M16) uses its estimate, which can be a gram off.
- Fine units (`g` priced per 100 g, centimetres) and labels with both price and weight are left
  out; either would be a new unit or rule kind, which readers of older events never meet.
- No scale driver is built; the seam is a type and a test double.
