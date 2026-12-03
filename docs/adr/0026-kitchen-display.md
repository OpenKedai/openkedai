# 0026. The kitchen display

- Status: Accepted
- Date: 2026-10-28

## Context

Kitchens want orders on a screen as well as, or instead of, paper: grouped by station (grill,
wok, drinks), with how long each has waited, and a way to mark food done. The screen is often a
cheap Android tablet or a TV, not a device that runs the POS app. Everything else in OpenKedai is
built from events (ADR 0004) and syncs through the hub (ADR 0019), and the POS must never wait on
the network to take or print an order (ADR 0002).

## Decision

**A page served by the hub, paired like a device.**
- The hub serves the kitchen display at `/kds`: a separate page of the back office build that runs
  in any modern browser. An app mode of the POS can come later if asked for.
- A screen pairs with a pairing code from the back office or a POS, and becomes a device of the
  shop with its own token. Removing it from Devices stops it at once.
- It needs a hub. A single-device shop without one keeps printing kitchen tickets.

**Stations are catalog rows.**
- A station (`kitchen_stations`) has a name, the categories it shows (none means every item), and
  the minutes after which a ticket turns amber and then red (10 and 20 by default; each station
  sets its own).
- Stations are edited on the back office's Kitchen page and sync to devices like the menu, so a
  POS knows the shop has a kitchen display.
- Each screen picks one station; several screens can show the same one.
- Each screen has its own text size (normal, large, extra large), kept in the browser, for a TV
  read from across the kitchen.

**Tickets are worked out on the hub from events.**
- A ticket is one send to the kitchen of one order (`order.sent_to_kitchen`), as on paper, cut
  down to the station's categories. Items moved in from another order that the kitchen already had
  are a ticket of their own, saying where they came from.
- Voided and moved items stay on the ticket, struck through, so cooks stop.
- **Done without a bump** (amended 2026-10-28, after testing on devices; the maintainer's call):
  - a ticket is done once every item left to cook is bumped, and done by itself when nothing is
    left to cook (every item voided or moved away);
  - a station can **clear paid orders' tickets** (`clear_when_paid`), for shops where guests pay
    after eating. It is off by default: in a pay-first shop every ticket would go at Charge;
  - a station leaves out tickets sent more than 10 minutes before it was added (its ULID id
    gives the time), so a shop adding stations mid-day doesn't get the morning's orders to
    cook. The margin allows for a device's clock behind the hub's.
- `GET /api/kitchen?station=` returns the station's open tickets, oldest first, and the last 20
  finished ones, for orders sent in the last 12 hours. `stationTickets()` in core does the work;
  the hub replays the orders on each request, so every screen agrees and nothing is kept on the
  screen.
- The page asks again when the hub's live connection says something changed (ADR 0019), and
  every 30 seconds in case a notice was lost.
- Ages use the hub's clock, sent with each answer, so a tablet with a wrong clock still shows the
  right times.

**Bumps are events.**
- `order.kitchen_bumped` and `order.kitchen_recalled` carry a station and line ids. The screen
  writes them like any device, through `POST /api/events`, with its device id as the staff id.
- An order line keeps, per station, when it was finished. The first bump stands when two screens
  bump the same line.
- They apply whatever the order's status: food is often cooked after paying, and items can leave a
  merged order that is then cancelled.
- So bumps survive a reload, show on every screen of the station, and reach every POS, where a
  later milestone can show "ready".

**When the hub goes away.**
- The screen says so, with the time of its last update, and keeps showing the tickets it had.
- Bumps and recalls made meanwhile show at once and wait in the browser's storage. They are sent
  when the hub is back (resending is safe), and the screen catches up with what came in meanwhile.
- New orders can't reach a screen while the hub is away. Kitchen printers keep working: the POS
  prints directly, as before.

**The POS sends to the kitchen when it has a kitchen printer or the shop has a station.** Without
either, items stay unsent, as before. With both, the same send prints and shows on screens.

## Consequences

- Kitchen screens cost nothing to add: any browser on the shop's network.
- The hub does a little more work for each screen on each change: replaying the day's kitchen
  orders. Fine for a café or restaurant; not measured for very busy shops.
- A shop must add at least one station before the POS sends anything to screens.
- Kitchen printers don't route by category yet; stations do. Routing printers the same way is a
  small follow-up.
- A screen's pairing lives in the browser's storage. Clearing it, or a private window, means
  pairing again.
