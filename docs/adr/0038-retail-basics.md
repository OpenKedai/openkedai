# 0038. Retail: the retail channel, barcodes and prices at the till

- Status: Accepted
- Date: 2026-12-01

## Context

M15 makes OpenKedai usable in a shop that sells goods off a shelf: no tables, no kitchen,
thousands of products found by barcode or by name, and prices sometimes keyed in at the till.
Most of the till already fits. What it lacks is a way to record a retail sale, codes on products,
fast lookup, prices entered at the sale, and product import.

Three facts from the code shape the decisions:
- `order.opened` is the only event with a sales channel. It already captures the pricing mode and
  service charge rate the channel gave when the order opened, so replaying an order never depends
  on later settings. `order.item_added` already captures the name, unit price, tax code and rate,
  and service charge flag of each line. A price typed at the till fits it as it is.
- `readEvent` (ADR 0030) keeps unknown fields but checks known ones strictly. A channel value an
  older release doesn't know fails `z.enum` in `order.opened`, in the outlet's catalog row
  (`channelPricing`, `serviceChargeChannels`) and in older apps' hub answers. Older releases
  can't read a retail sale at all, so a new channel can't ship as an informational change.
- Catalog rows sync whole, by version, and the first change to reach the hub wins (ADR 0019).
  A uniqueness rule across rows (one barcode, one product) can't be checked by the hub when two
  offline devices each make a valid change.

The maintainer decided on 2026-12-01: a retail sale records a new channel, `retail`; nothing has
been released publicly and nobody uses it, so breaking changes and an API version step are
allowed; a retail register defaults new products to `NT` until a tax adviser answers; M15 is
built in three parts (catalog and back office, the register, keyboard scanners).

## Decision

**A new sales channel, `retail`, with an API version step.**
- `SalesChannel` becomes `"dine_in" | "takeaway" | "delivery" | "retail"` in core, the event
  schemas, the catalog row schemas, the country pack's schema, the plugin SDK and every list of
  channels in the apps. The retail register opens every order on it, without a table.
- It is treated as a change to money (ADR 0030: when unsure, it is). The channel picks the service
  charge and pricing mode an order opens with, reports and CSVs total by it, and an older app
  can't read it. So `HUB_API_VERSION` and `HUB_MIN_API_VERSION` both become **2** (ADR 0035's
  rule for money). A version-1 app gets 426 and "Update the app" from a version-2 hub and keeps
  selling offline; a version-2 app with a version-1 hub is told to update the hub. Nothing is
  filtered per version: a hub serving version 1 would have to hide retail orders and outlet
  settings from older apps, which loses data for no gain while no shop runs a release.
- `order.opened` is written with `schemaVersion` 2 (a per-type version in core); every other type
  stays at 1. Readers accept both, as ADR 0030 says.
- M15b's step (weighed quantities) moves from 2 to **3**, with its minimum raised to 3, as before.
- The release that carries this says, in its notes, that the hub and every app must be updated
  together, hub first.
- `pnpm compat` (ADR 0036) can't pass a normal run across a deliberate break, and the floor stays
  at `v0.1.0-rc.2`. Instead the test reads both hubs' ranges from `GET /api/hub`. When the
  previous release's version is below this hub's minimum, it runs a **break check** in place of
  the scenario: the older devices must fail to move a shop to this hub, and this hub must answer
  a request carrying the older version with 426 and `update: "app"`; this release's devices must
  fail against the older hub, which must answer with 426 and `update: "hub"`. It reports "PASS
  (expected break, API 1 → 2)". Any other outcome fails. The full scenario resumes with the next
  release. Moving the floor instead was considered: it would skip silently, and it means
  guessing the tag the release will get.

**What a retail register is: a setting of the outlet, which a device can override.**
- The outlet has `registerMode`, `restaurant` (the default) or `retail`. It decides the defaults
  for new products wherever they are made (back office or device) and the register a device shows.
- Each device has a local setting that follows the outlet, or forces `restaurant` or `retail`.
  A shop with a café counter and a retail till sets the outlet to one and that one device to the
  other.
- The retail register hides the channel picker, the table field, the floor plan and QR orders,
  and opens orders on `retail`. Kitchen tickets still follow each product's `sendToKitchen`
  (ADR 0014: a bakery's retail till may send a cake order); retail products default it to off.
- New products on a retail outlet default to no kitchen ticket, no service charge, and the pack's
  retail tax code. That code is data in the country pack (`productDefaults.retail.taxCode`, `NT`
  for Malaysia; ADR 0006), not code. An outlet that isn't registered sells everything under the
  pack's unregistered code, as before. Service charge on `retail` is off because the pack's
  default channels don't include it; an owner may tick it like any other channel.
- Retail receipts don't print a channel line (there is no table and "Retail" says nothing).
  Floor plan and QR ordering don't apply: retail orders have no table, and the guest menu leaves
  out products sold at an entered price.

**SKUs and barcodes.**
- A product has an optional `sku` column (up to 40 characters, compared without case) and any
  number of barcodes. Both are unique per outlet among active products.
- Barcodes live in their own synced table, `product_barcodes`, one versioned row per code,
  whose id is made from the outlet and the code (`<outletId>:<code>`), as organizations take the
  tenant's id (ADR 0033). Two offline devices giving one code to two products write the same row,
  so the first to reach the hub wins and the other device takes the hub's row: uniqueness holds
  by construction. The losing device is told, from the stale rows the hub already returns.
  Removing a code archives its row; giving it to another product rewrites the row.
- SKUs stay a column: one per product, set mostly in the back office, and checked when saved, on
  the hub and on the device. Two offline devices can still give one SKU to two products; the back
  office lists duplicates, and an import refuses a row whose SKU matches more than one product.
  No database `UNIQUE` index on either: a sync must never fail on a constraint.
- **Normalisation** (core, `normalizeCode`): spaces and control characters are dropped. A code of
  8, 12, 13 or 14 digits must pass the GS1 check digit. 12 digits (UPC-A) become 13 with a leading
  zero; 14 digits starting with zero become 13; EAN-8 stays 8 digits, and an EAN-8 sent
  zero-padded to 12, 13 or 14 digits (13 digits starting `00000`) becomes its 8 digits again
  (added 2026-12-01 in M15's review). Any other code (Code 128
  text, a shop's own numbers) is kept as typed, 1 to 48 printable ASCII characters. Scans,
  saves and imports all go through it, so a UPC-A scan finds an EAN-13 stored with a zero.
- **Scale barcodes (M15b):** EAN-13 codes starting 20–29 are stored and found like any other now.
  M15b adds a resolver after the exact lookup that reads the item code and the embedded price or
  weight by a layout setting; lookup already returns a result kind that can carry them.
- **M16:** variants are ordinary products grouped under a parent, so each keeps its own SKU and
  barcodes and no event changes. Stock takes find products through the same lookup, and stock
  CSVs key on SKU then barcode, like the product import.

**Prices entered at the sale.**
- A product can be **open price** (`openPrice`): adding it asks the cashier for the price. The
  line is an ordinary `order.item_added` with the entered `unitPrice`, plus an optional
  `priceEntered: true`, informational.
- A **custom amount** line has no product: `productId` is the reserved `custom`, the name is what
  the cashier typed or "Custom amount" in the register's language, the tax code is chosen from
  the pack (default as for a new product), and it never goes to the kitchen.
- Both prices are in the order's pricing mode, more than zero, and through the money module only.
- Who may use them is an outlet setting, `openPriceRole`: the lowest role that may (`cashier` by
  default, so a cashier can sell an item without a barcode; `manager` or `owner` to restrict).
  The POS checks it like other role rules; the hub doesn't police device events.

**Lookup and search live on the device, in memory.**
- When the catalog loads, the POS builds a code index (normalised barcode and upper-case SKU to
  product) and a search index (each name folded to lower case without accents, and its words).
  A search matches every word of the query as the start of a word in the name, or anywhere in a
  name with Chinese characters, which has no spaces; an exact code match comes first, then names
  that start with the query, then the rest, then by the menu's own order. Up to 50 results.
  Pinyin and translated names are not searched.
- Thousands of products need no database index on the device; a test holds 5,000 products to a
  time budget.

**Product import is a back office feature, previewed before saving.** A CSV in UTF-8 (columns
`id`, `name`, `category`, `price`, `tax_code`, `sku`, `barcodes`, `open_price`,
`service_charge`, `send_to_kitchen`; only `name` required). Prices go through `parseMoney`.
A row updates the product with its `id`, else its `sku`, else it creates one; unknown categories
are created. The preview lists each row's action and errors; the commit re-reads the same file,
refuses if the catalog changed since the preview, and saves all rows or none. The export writes
the same columns.

**Keyboard scanners** type like a keyboard. Turning keystrokes into scans (timing, terminator,
prefix and suffix, telling a scan from typing) is plain TypeScript in `apps/pos/src/pos/`, tested
in Node. Platforms only deliver key presses with their times: `keydown` on the web, a small Expo
module (`openkedai-keys`) on Android (the activity's window callback) and iOS (a hidden first
responder's `pressesBegan`). Anything that needs a device is checked by hand on devices.

## Consequences

- The M15 release turns away every app from rc.2 until it is updated, and its apps need the new
  hub. With only test devices that is cheap now and expensive later, which is why the channel is
  added before the first public release.
- Older devices' unsynced sales are kept and sync once the app is updated.
- The compatibility test checks a refusal, not a working pair, for one release. A second break
  in the next release would need the same check, and the policy should stay that breaks
  are rare.
- A plugin's `SalesChannel` gains a value. Contributions that list channels keep working and
  those without a list apply to retail too; `PLUGIN_API_VERSION` doesn't change, since nothing a
  plugin wrote stops loading.
- Barcode ids carry the code, so a code can't be renamed in place, only archived and rewritten.
- Devices still fetch the whole catalog on each change. 2,000 products measured about 43 KB
  gzipped (670 KB of JSON) and 78 KB with a SKU and a barcode each, applied in 0.4 s on Node; how
  long a cheap Android tablet takes is measured in M15. A delta catalog would need a new route and
  a feature name; it waits for that measurement.
- Retail tax at the till stays a default in the pack until a tax adviser answers.

## Notes

- **2026-12-02:** the sentence above that moves M15b's step to version 3 no longer holds. The
  maintainer decided that weighed quantities ship in the same release as M15, inside API version
  2, so shops update once: see [ADR 0039](0039-weighed-quantities.md). `HUB_API_VERSION` and
  `HUB_MIN_API_VERSION` stay 2. Also since then, the product import reads files from other
  systems (CSV in any common encoding or separator, or `.xlsx`), mapped to this ADR's columns
  first by a mapping the owner can correct; the mapping travels with the preview and is covered
  by its fingerprint.

## Note (2026-12-03): the break predates the public repository

The API 1 → 2 break is between `v0.1.0-rc.2` and the first public release, `v0.1.0-alpha.1`. The
rc builds were never distributed and their source isn't in the public repository, so the break
check against rc.2 ran only before publishing (`pnpm compat` on 2026-12-03, against rc.2:
"PASS (expected break, API 1 → 2)" both ways). The public release's test skips, with the floor at
the alpha (ADR 0036). The break check stays for a future break. Events stored by rc.2 still
replay in the tests from their fixture (`stored-v0.1.0-rc.2.json`).
