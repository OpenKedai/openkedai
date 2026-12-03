# 0041. The customer-facing display

- Status: Accepted
- Date: 2026-12-02

## Context

Shops want a screen facing the customer that shows the order as it is rung up: what was added,
the total, what is due, the change, and the DuitNow QR to scan when paying by QR. In Malaysia it
is often a cheap Android tablet or an old phone on a stand beside the till, sometimes a second
screen built into the till itself (Sunmi D2s and similar).

The kitchen display (ADR 0026) already answers the hardware question: a page the hub serves,
paired like a device, in any browser. A customer display differs in four ways that shape this
decision:

- It shows **one till's** order, not the shop's, and it faces the public. It must never show
  other orders, other tills, staff names or anything the shop would not hand the customer.
- Much of what it shows is **not in the events**: which open order is on the till's screen, that
  the cashier picked cash and typed RM50 (so the change is RM12.30), that the static DuitNow QR
  is showing, the exact-amount QR an integrated payment returned (ADR 0027). Those live in the
  till's screens and never become events, rightly.
- It must feel live: a scan at the till should show on the display in a blink, on a LAN.
  Order events do reach the hub quickly (every stored event kicks the sync engine, which pushes
  at once), usually in tens of milliseconds. But a push waits behind a sync already running (a
  catalog download, a page of another device's events), and behind the engine's back-off after
  an error, up to 10 seconds. A display that reads events would lag exactly when the shop is
  busy.
- The till must never wait for it. CLAUDE.md forbids a network call on the path of taking,
  paying or printing an order.

## Decision

**A page served by the hub at `/display`, paired like the kitchen display, bound to one till.**
- A fourth page of the back office build (`display.html`, beside `kds.html` and `guest.html`).
  Any modern browser: a tablet in kiosk mode, a phone, a TV's browser.
- It needs a hub, as the kitchen display does. **A single-device shop without a hub gets no
  customer display for now.** The till can still turn round, as today.
- A display is paired with a **display pairing code** made either on the till it will follow
  (Settings → Customer display → Pair a display, owners and managers) or in the back office
  (Devices → Add a customer display, choosing the till). The code carries the till's device id;
  the binding is made by staff, never on the display itself, so a customer touching the screen
  can't switch it to another till. To follow another till, it is paired again.
- The display becomes a device row of the shop (code `D1`, `D2`, …, its name, listed on Devices
  with "Customer display · shows Counter") so it can be renamed and removed like any device.
  Removing it stops it at once.

**A display token can do nothing else.**
- Display tokens and display pairing codes live in their own tables of the hub's registry
  (`display_tokens`, `display_pairing_codes`), not beside device tokens. Every existing route
  checks device tokens only, so a display token is refused by `/api/events`, `/api/catalog`,
  plugin routes and the rest by construction, and an older hub after a downgrade doesn't know
  display tokens at all.
- It is accepted only by `GET /api/display` (its till's current state and the shop's name,
  languages and currency), `GET /api/display/qr` (the shop's static DuitNow QR image, which is
  printed on a stand at the counter anyway) and the live WebSocket. A stolen display token shows
  what the display shows.
- Pairing is rate-limited per address like device pairing.

**The till publishes what the display shows: a small snapshot, fire and forget.**
- The display doesn't read events. The till builds a **display state** from the order it has on
  screen (amounts from core's `orderBill`, `orderParts` and `cashDue`, never computed again) and
  from the checkout's own state, and sends it with `POST /api/display/state`. The hub validates
  it against a schema, keeps the latest per till **in memory only**, and tells the till's
  displays over the live WebSocket (`{ type: "display" }`, sent to those sockets only); each
  display then fetches it. Nothing is stored: a display state is not a record.
- The send never blocks the till. `publish()` returns at once; one request is in flight at a
  time and only the newest state is sent after it (older ones are dropped, not queued); each
  request gives up after 2 seconds; a failure is dropped and the newest state retried once after
  2 seconds. A line added and removed before the request leaves simply never shows.
- **Nothing is sent while no display follows the till.** The till starts quiet, sending only an
  empty idle state; the hub's answer says how many displays follow it. When the first display
  pairs or connects, the hub tells the till (`{ type: "display" }` on the till's own sockets) and
  it sends its current state. So no order leaves the till for a display the owner never paired.
- The schema is the privacy boundary. It has lines (name as ordered, quantity, option names, the
  line amount and its discount), the bill's totals and tax rows, and payment figures. It has no
  field for staff, notes, order fields (a phone number for pickup), table, other orders or
  anything about other tills; the hub stores only the fields the schema names, so a newer till
  sending more can't make an older hub pass it on.
- Quantity is a positive number with an optional unit, so weighed items (M15b) show as
  `0.452 kg` without a change to the schema's shape.

**Which order is current, and what the display shows when.**
- The till's current order is the one on its register or checkout screen (the app's
  `currentOrderId`). Recalling another open order makes that one current. Screens that work on
  another order (a refund, an old receipt) don't change it.
- **Idle** (the shop's name, a welcome, and the source link the licence asks for): no current
  order, an order with no lines left, the till locked or signed out, the till offline from the hub
  for more than 60 seconds, or the hub restarted and the till hasn't sent since.
- **Order:** lines as rung, newest at the foot and scrolled into view, discounts under their line,
  then subtotal, discount, service charge, tax rows (or "includes SST" with inclusive prices) and
  the total.
- **Payment:** the amount due in large figures (a split bill's part says "Part 2 of 3"; cash shows
  the rounded amount), then, by method: cash with what was tendered and the change; card ("pay on
  the card reader"); DuitNow QR with the shop's static QR beside the amount to enter, or an
  integrated payment's exact-amount QR drawn on the page from the string the till already has.
- **Thank you:** the amount paid (and the change in cash) for 15 seconds, then idle. A part of a
  split bill shows its own thank-you, then the next part's payment.
- While the till is on another screen (settings, the floor plan, orders), the display keeps
  showing the current order. Locking the till clears it.

**Languages.** The display's labels follow the shop's receipt language, with the receipt's second
language beneath when one is set (ADR 0021), so it matches the receipt. A language button on the
display lets a customer pick English, Malay or Chinese for their own order; it goes back to the
shop's at idle. Item names are shown as ordered; they aren't translated anywhere in OpenKedai.

**When the display loses the hub** it keeps what it showed for 60 seconds (a Wi-Fi blip mid-sale),
then shows the idle screen with a small "not connected" note, so a stale order doesn't stay on a
public screen. It catches up when the hub is back. A hub update past the page's API version
reloads the page, as the kitchen display does (ADR 0035).

**Feature name `customer-display`** (ADR 0035): the till sends states and makes display pairing
codes only when its hub lists it, and shows Settings → Customer display only then. The display
page and the back office are served by the hub, so they always match it. No event, catalog row or
schema changes, so no API version step.

**A second screen on the same till, later.** The till publishes through a `DisplaySink`
interface (`publish(state)`); the hub is one sink. A built-in customer screen (Android's
`Presentation`, an external display on iPad) would be another sink rendering the same
`DisplayState` on the till itself, with no hub and no network, which would also give
single-device shops a display. Not built now: it needs native code per platform.

## Consequences

- A customer display costs nothing to add: any browser on the shop's network, paired in a
  minute.
- Display updates don't depend on sync: a busy hub or a backlog of events doesn't slow them, and
  a lost update is replaced by the next. In return the display shows what the till believes; a
  till with a wrong total would show the same wrong total (as its receipt would).
- After a hub restart displays are idle until their till changes something or reconnects (it
  sends its current state when its live connection opens).
- The till sends one small request per change while a display follows it: on a LAN a few
  kilobytes, many times a minute at a busy counter. A cloud-hosted hub carries the same traffic
  over the internet; the docs say a display wants a hub on the shop's network.
- Shops without a hub have no display until the second-screen sink is built.
- A display shows one till. A shop wanting one screen for two tills (a queue board) needs another
  design; this one leaves room for it in the feed, not in the binding.
