# 0028. QR table ordering

- Status: Accepted
- Date: 2026-10-28

## Context

Guests want to order from their phone at the table, in their own language, without waiting for
staff. The phone belongs to a stranger, so it has to be treated as untrusted: it must never write
events, see costs, staff or other tables, or be able to flood the shop. A phone on mobile data
can't reach a hub on the shop's LAN, and an `http://` address shows as "Not secure", so the maintainer
decided that QR ordering needs a public `https://` address (2026-10-28). Later, a queue
(attendant, a self-serve tablet at the door, an online queue) should reuse the same pieces.

## Decision

**One customer area, under `/guest/`.**
- The hub serves the guest page at `/guest/` (a third page of the back office build) and its API
  under `/guest/api/`. It shares no cookies or tokens with the back office (ADR 0020) or devices
  (ADR 0019).
- A QR code opens `https://<public address>/guest/#<code>`. The code is in the fragment, so it
  is never sent in the address, logged or passed on as a referrer. The page sends it in an
  `x-guest-code` header.
- Every `/guest/` answer has a strict Content Security Policy (same origin only, no framing),
  `no-referrer`, and no cookies. API answers aren't cached. The page loads nothing from
  elsewhere: no outside scripts, fonts or analytics.
- QR ordering is off by default. Owners switch it on in the back office, and only when the hub
  has an `https://` public address (`OPENKEDAI_PUBLIC_URL`, or the platform's on Render,
  Railway and Fly). Any self-hosted hub with HTTPS qualifies.
- Later kinds of access (a queue ticket, an online join link) are other code kinds in the same
  area.

**Codes.** Each code is 128 random bits (22 characters). The hub's registry stores only its
SHA-256 hash, so a code finds its shop on a hub with several. Two kinds, chosen per shop:
- **A permanent code on each table:** printed once and stuck on the table.
  - It is derived from a key in the data folder (`guest-codes.key`, outside the databases and
    their backups), the shop, the table and a generation. So the back office can show the same
    QR again; replacing one table's code, or all, moves to the next generation.
  - A hub restored without the key file replaces the codes it can't show, and the owner prints
    them again.
- **A code per sitting:** staff print it on the POS's receipt printer when they seat a party. It
  is random, shown once, and stops working when the party leaves. Printing again for a party
  that is eating replaces its slip; at an empty table it starts a new party.

A wrong, replaced, forged or malformed code, or one of the kind the shop doesn't use, gets the
same 404 answer. Only a valid code learns that its shop has ordering off.

**Parties.** A party is one group's visit to a table, kept by the hub as a row of its own.
- It starts with the first request at a table, or when staff print a sitting code. If staff
  already opened an order there, the party takes it.
- It ends once all its orders are paid or cancelled. A party that never ordered ends after 30
  minutes without a request (3 hours if staff printed its code).
- A guest's page shows only its own party's requests and bill. So with permanent codes, the next
  guests at the table see nothing of the last ones.
- **New guests at a table with an open order** (amended 2026-10-29, after testing on devices; the
  maintainer's call): the hub can't tell guests still eating from an order someone forgot to close.
  So when staff print a sitting code at a table with an order open, the POS asks whether these are
  the same guests or new ones.
  - Same guests: as above, the party eating there keeps going with a new code.
  - New guests: a new party starts beside it with none of those orders as its own (the party
    keeps their ids, `other_order_ids`). Its first accepted request opens a new order on the
    table, and its page never shows the other orders. The group already there keeps its party,
    code and order, for staff to settle.
  - A later reprint for the same guests goes to the newest party.
  - Permanent table codes are unchanged.
- A later queue adds parties that wait (joined, called, then seated, or left or no-show) before
  they have a table. Its orders then attach at the table as here.

**Guests never write events.**
- The phone sends product and modifier ids, quantities and a short note per line.
- The hub checks each line against its own catalog and each modifier group's minimum and
  maximum, prices it there, and holds it as a request.
- Staff accept or reject it on the POS. Accepting is one call to the hub, which writes the usual
  order events itself, at once:
  - `order.opened` on the table if it has no open order (else the party's order, or the table's);
  - `order.item_added` for each line;
  - `order.sent_to_kitchen` for the kitchen items.
- **Who the events are recorded under:**
  - They are written by a device the hub adds to the shop, "QR ordering" (`qr-ordering`), which
    has no token and is left out of the Devices lists.
  - The staff id is the staff member who accepted, or that device's id when accepted on its
    own, as kitchen screens record bumps (ADR 0026).
  - So two tablets can't both accept a request, and a crash can't leave one half done.
- The accepting device stores the events straight away and prints the kitchen ticket, as
  **Send to kitchen** does. Kitchen screens see the order through the usual feed.
- Event payloads are built with the same helpers as the POS (`orderOpenedPayload`,
  `taxSnapshotFor` in `packages/db`), so an order looks the same whoever wrote it.
- **Auto-accept** is a setting, off by default. It applies only to parties staff seated (a
  sitting code, or an order open on the table): a photographed table code at an empty table
  still waits for staff.
- Auto-accepted orders print on devices with "Print QR orders accepted on their own on this
  device" on (off by default). Each device remembers what it printed.
- Requests nobody answers expire after 20 minutes, and the guest is told.

**Limits, all in memory.** No outside service is needed (ADR 0012). Each limiter holds at most
20,000 keys. The limits per address are looser than per table: guests on a shop's Wi-Fi, or
behind a mobile carrier's shared address, all share one address, and each open page asks every
10 seconds.

| What | Limit |
| --- | --- |
| Reads per address | 300 a minute |
| Requests sent per address | 30 in 10 minutes |
| Requests sent per table | 10 in 10 minutes |
| Waiting requests per table | 3 |
| Wrong codes per address | after 20 in 10 minutes, every call from it gets 429 |
| One request | 20 lines, 20 of each, 20 modifiers per line, a 140-character note, an 8 KB body |

**Forwarded addresses.** Behind a proxy every customer shares the proxy's address, so the
client's address from `X-Forwarded-For` counts only when configured: `OPENKEDAI_TRUST_PROXY`
(`off`, `on`, a number of hops, or addresses and ranges). It defaults to off, and to one hop on
Render, Railway and Fly, where every request comes through their proxy.

**Notes are cleaned.** Control characters can drive an ESC/POS printer, and direction overrides
can disguise text, so both are removed. Line breaks become spaces, and the note is cut to 140
characters.

**What the page sees:**
- the shop's name, the table's name, and the menu (names, prices, categories, choices);
- whether prices include SST, and the dine-in service charge;
- its party's requests;
- if the shop chooses, its party's running bill: items, quantities and the total. It is off by
  default, and shows no payments, staff or discount reasons.

It sees no costs, tax codes, staff, devices or other tables, and nothing about other parties.
The hub stores no personal data about guests: no names or phone numbers, and no network
addresses in its databases. The limiters hold addresses in memory for their window only. The
server's request log on stdout includes addresses, as it does for every request, but never the
code, which isn't in the address.

**A pause switch.** Owners and managers pause QR orders on the POS (QR orders screen) and in
the back office. The page still shows the menu but says ordering is paused. A shop setting can
also take orders only at tables where staff have opened an order.

**Not built yet: a port serving only the customer area.** Everything guests need is under
`/guest/` and `/assets/`, so a reverse proxy or tunnel can expose just those today (the guide
shows how). A separate port can come later if shops ask.

## Consequences

- A phone can't change prices, tax or anything already recorded. The worst it can do is send
  requests staff reject, within the limits.
- QR ordering needs the hub to be up and reachable from the internet. Taking, paying and printing
  orders on the POS still never wait on it (ADR 0002).
- The hub now writes order events itself, though only for accepted guest requests and under a
  device of its own. Reports count them like any order, and they close when paid on a POS.
- A shop restored without `guest-codes.key` prints its table codes again.
- Limits live in memory, so a restart forgets them. That is acceptable for floods, which the
  limits only slow down.
- The guest page carries the back office's shared code (React and the three languages), about
  120 KB gzipped on first load. Splitting it out is a later optimisation.
- Product names show as the shop typed them, since the catalog has one name per product. The
  page's own words follow the guest's language.
