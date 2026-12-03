# 0040. Stock

- Status: Accepted
- Date: 2026-12-02

## Context

M16 gives a shop stock on hand per product and outlet: goods received, adjustments with a reason,
stock takes, sales and refunds moving stock, a low-stock report, variants, and a cost price for
the stock's value. Cafés must see no change.

Facts from the code that shape the decisions:
- Devices sell offline and pull the whole event log from the hub; the hub relays every event to
  every device (ADR 0019). Anything in an event reaches cashiers' devices.
- Catalog rows sync whole: `exportCatalogRows` selects every column of `products`, and devices
  push rows back. A cost column on `products` would sit on every device.
- Orders are replayed from their events (`forOrder`, `replayOrder`) whenever they are needed;
  nothing keeps a projection across restarts. Each store has a storage cursor (`since`) and a
  `local_settings` table that never syncs.
- A device stores what it pulls and never forgets an event, even when its hub is restored from
  a backup. A hub's backup is one SQLite file, so tables kept beside its events stay consistent
  with them.
- Order events can arrive late: a line added on one device may reach the hub after another
  device closed the order. Its ULID sorts it before the close, so the replayed order includes it.
- Weighed lines (ADR 0039) count thousandths of a kilogram, litre or metre.

The maintainer decided on 2026-12-02 that everything in M16's row is in scope, including
variants, cost price, stock takes and the low-stock report, and that recipes and several outlets
sharing a catalog must not be designed out.

## Decision

**Stock is counted in thousandths, for every product.** One piece is 1,000; a measured product
counts thousandths of its unit (ADR 0039). A product changing between pieces and a unit keeps
its history meaningful, and one integer type serves both. Screens format it with
`formatQuantity`.

**Movements are events; sales and refunds move stock through the projection.**
- New event types, not tied to an order: `stock.received` (lines of product and quantity, an
  optional supplier, reference and note), `stock.adjusted` (lines of product and a signed
  `delta`, a `reason` and an optional note) and `stock.counted` (a stock take: lines of product,
  `counted` and `expected`, a `takeId`, a `source` and an optional note).
- Reasons are short codes kept as strings (`damaged`, `expired`, `lost`, `stolen`, `found`,
  `used`, `correction`, `other`), shown translated when known and as written otherwise: a new
  code never makes an older reader refuse an event.
- A sale moves stock when its order closes: each billable line takes its product's stock down by
  its quantity (pieces × 1,000, or its thousandths; a price label's `estimatedQuantity`). Open,
  cancelled and voided lines move nothing. Custom amounts have no product.
- A refund asks whether the goods go **back on the shelf** or are **written off**: each refund
  line gains `restock?: boolean`, absent meaning back on the shelf (as every refund before M16
  is read). A written-off refund moves nothing and shows in the history as written off.
- None of this changes money, so under ADR 0030 it ships in any release without an API version
  step: older readers keep `stock.*` events and the new refund field and ignore them.
- Transfers between outlets come later as `stock.transfer_out` and `stock.transfer_in`; the names
  are reserved.

**Devices converge because every movement is a difference.**
- Received, adjusted, sold and refunded are signed amounts, and a count is stored with what the
  counting device expected, so it applies `counted − expected`. Sums don't depend on the order
  events arrive in: two devices selling offline agree once they have the same events, and a
  replay gives the same counts.
- The cost is a known limit: a sale made on a device that hadn't synced before a count is in
  the shelf the counter saw but not in `expected`, so it is taken off twice. The stock take
  screen says when the device last synced, and the back office lists devices not seen since.
- The projection reads events only, never catalog settings, so it is the same whatever a
  product's settings were when it replays. Recipes later snapshot their ingredients onto the
  sold line (an informational field), and the same function maps a line to stock movements.

**The projection is kept, and caught up from a cursor.**
- Device and hub keep the same two local tables, never synced: `stock_levels` (on hand per
  outlet and product) and `stock_history` (one row per product movement: kind, signed delta,
  quantity, who, device, why, when, and the order or event). A cursor and a projection version
  sit in `local_settings`.
- `catchUpStock` reads events after the cursor in batches of 500. Stock events add their rows.
  An order is recomputed from its events when the batch has its `order.closed` or
  `order.refunded`, or any event of an order that already has rows: its old rows are replaced by
  its new ones. Rows have ids made from what they record, the level of each product the batch
  touched is summed again from its rows, and the cursor moves last, so a batch cut short (a
  crash, the app killed) runs again with the same result, without needing a transaction. A late
  event changes an order's stock exactly once.
- With nothing new, a start reads one setting. The whole log is read only when the projection
  version changes or the tables are new (the update to M16): once, in the background, while
  selling goes on. A property test checks that any split into batches, any arrival order and
  late events give the same tables as one pass; the budget measures the first pass over 20,000
  orders and a sale's catch-up.
- The device catches up after it records a close, refund or stock event and after each sync
  pull; the hub after each push it stores and before it answers a stock page.

**Tracking is a product setting, off by default.** `trackStock` decides whether a product shows
stock, warns and appears in stock pages and reports; it doesn't change the projection, which
counts every product. Turning it on asks for a count, whose difference sets the starting level.
A café never sees stock.

**Selling is never blocked.** Stock may go negative. The outlet's `warnOutOfStock` (on by
default) shows a notice when a tracked product at or below zero is added; nothing stops the
sale. Who may receive, adjust and count is the outlet's `stockRole` (managers by default).

**Stock takes.**
- On a device: a take is a draft kept locally (scanned or searched products and their counts);
  each count captures `expected` from the device's projection at that moment, so sales made while
  the take goes on are counted once. Finishing writes `stock.counted` events of up to 500 lines.
- In the back office: a CSV (`id`, `sku`, `barcode`, `counted`; keyed by id, then SKU, then
  barcode, like the product import) is previewed with expected, counted and difference, and
  committed with `expected` read at that moment.
- Products not counted are left as they are. The envelope's staff is who; the note is why.
- The product import's `stock` column writes the same event with source `import`, which is how
  initial stock arrives.

**Variants are products grouped under a parent.** Products gain `parentId` and `variantLabel`
(`Red / L`). One level only: a variant can't be a parent. A parent with active variants isn't
sold itself: its tile opens a picker of its variants, while search and scans find variants
directly. Each variant has its own SKU, barcodes, price, stock and cost. Orders name the variant,
so no event changes. The import and export gain `parent` (the parent's id or SKU) and
`variant_label`.

**Cost prices stay on the hub.**
- Cost lives in hub-only tables: `product_costs` (the current cost per product, per piece or per
  unit) and `product_cost_changes` (each change: cost, when, who, and the receipt event it came
  with). They are not catalog tables, so no device ever receives them, and costs are never put
  in events.
- The back office edits cost on the product form, in the import and export (`cost`), and when
  receiving stock with a cost per line. Devices receive stock without cost.
- A single-device shop has no back office, so it has no cost price or stock value until it runs
  a hub (a hub on a laptop or in the cloud is enough). Stock, stock takes and the low-stock list
  work on the device alone.
- **Valuation is latest cost:** on hand × current cost, half up per product; negative stock
  counts as zero and is flagged. The cost history is kept, so an average-cost option can come
  later without a migration.
- Plugins never see costs.

**Low stock and reports.** Products gain `lowStock` (thousandths, optional). The back office's
stock page lists tracked products with on hand, the low-stock level, cost and value, filtered to
low (at or below the level), negative or all, with the value in total; each product's movement
history comes from `stock_history`. Exports: stock levels and movements as CSV. The POS shows on
hand in search results and the variant picker, and a low-stock list to owners and managers.

**Per outlet.** Levels and history are keyed by the event's outlet and the product, so a catalog
shared by several outlets later keeps separate stock.

**Plugins** see `stock.*` events in their feed like any event, and read levels through
`ctx.stock.onHand(productIds?)`, which bumps `PLUGIN_API_VERSION` to 3. They can't write stock
events: `emit` only writes `ext.*`.

## Consequences

- Stock needs no hub, works offline, and every device and the hub agree once synced.
- An unsynced device's sales during a stock take can be counted twice; the screens say when
  that may have happened.
- Two new local tables grow with sales (a row per sold line). 100,000 orders is about 300,000
  history rows, tens of MB on the hub and on each device.
- The update to M16 reads the whole log once on every device and the hub.
- Cost and stock value need the back office; a single-device shop gets them by adding a hub.
- Only latest cost is offered at first.
