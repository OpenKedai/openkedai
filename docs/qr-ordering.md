# QR table ordering

Guests scan a QR code at their table, see your menu on their phone in English, Malay or Chinese,
and send their order. Staff confirm it on the POS, and it goes to the kitchen printer or the
[kitchen display](kitchen-display.md) like any other order. Guests pay at the counter when they're
done. Paying on the phone comes later.

QR ordering is off until you switch it on. It needs a [hub](hub.md) that guests can reach from
the internet over HTTPS.

## What you need

Guests' phones are often on mobile data, and shops often keep guest Wi-Fi apart from the POS
network, so the hub needs a public `https://` address:

- **A cloud hub** ([Render](self-hosting/render.md), [Railway](self-hosting/railway.md) or
  [Fly](self-hosting/fly.md)) already has one.
- **A hub in the shop** can get one with Caddy or a Cloudflare Tunnel: see
  [HTTPS](self-hosting/https.md). Then set `OPENKEDAI_PUBLIC_URL` to that address, for example
  `https://pos.kedai.my`.

Behind a proxy or tunnel, also set `OPENKEDAI_TRUST_PROXY` (see
[Configuration](self-hosting/configuration.md)). Otherwise every guest seems to come from the
proxy's address, and the hub's limits treat them all as one phone. On Render, Railway and Fly
this is set for you.

Set up your tables first, on the back office's **Tables** page.

## Switch it on

In the back office, open **QR ordering**. Owners tick **Take orders by QR code**. You can also
choose:

- **Pause:** guests can still see the menu, but can't send orders. Use it when the kitchen is
  full or you're closing. Owners and managers can also pause from the POS.
- **Send orders to the kitchen without staff confirming:** off by default. It only applies to
  guests your staff have seated: a printed slip, or a table where staff opened an order. An order
  sent from an empty table always waits for staff, so a photo of a table's QR code can't send food
  to the kitchen.
- **Show guests their running bill:** off by default. Guests then see their party's items and
  total so far, never payments or anything about other tables.

## Choose your QR codes

**A permanent code on each table.** The page shows each table's QR code. **Print all** prints them
as cards; **Download** saves one as an image to print elsewhere. Stick them on the tables.

- Each group of guests (a *party*) sees only its own orders. Once a party has paid, the next
  guests at the table start with an empty page.
- **Take orders only at tables where staff have opened an order** makes guests wait for staff to
  seat them. Use it if you don't want orders from tables nobody is sitting at.
- **Replace code** makes a table's printed code stop working. Use it if a code was copied or
  shared. **Replace all codes** does it for every table. Then print the new ones.


![The back office's QR ordering page: a permanent code on each table chosen, and each table's QR code with Download and Replace code](images/en/office-qr-ordering.jpg)

**A new code for each party, printed on the POS.** Staff print a slip when they seat guests: on
the POS, **QR orders → Print a table's code**, then the table. It prints on the device's receipt
printer; with no receipt printer, the POS shows the code on screen for the guests to scan.

- A slip only works for that party. Once they pay, it stops working, so a slip left on the table
  orders nothing.
- If the table still has an open order, the POS shows it and asks whether these are the same
  guests.
  - **Same guests:** the party eating there gets a new slip, and the old one stops working.
  - **New guests:** they get an order of their own and see nothing of the open one. The open order
    and its slip stay as they are, for you to settle or move.

## Taking QR orders on the POS

When a guest sends an order, every POS shows **QR orders (1)** at the top of the register and on
the floor plan. Tap it to see what each table asked for, with their notes and how long they've
waited.

- **Accept** adds the items to the table's order (opening one if needed) under your name and sends
  them to the kitchen. The kitchen ticket prints on this device's kitchen printer, and shows on
  kitchen screens.
- **Reject** asks once more, then tells the guest to order with staff.
- A request nobody answers in 20 minutes expires, and the guest is told.


![QR orders on the counter tablet: table 4 asks for two Roti Canai, "Garing sikit", and two iced Teh Tarik, with Reject and Accept](images/en/pos-qr-orders.jpg)

Guests see on their phone when their order is confirmed. Prices come from your menu on the hub,
never from the phone. Guests can't change prices, discounts or anything already on the bill.

With orders sent to the kitchen without confirming, choose which device prints them: on that
POS, **QR orders → Print QR orders accepted on their own on this device**. They show on kitchen
screens either way, sent by "QR ordering".

## What guests see

The menu with prices and choices, a note for the kitchen on each item, and whether prices are
before SST and service charge. The page's words follow the phone's language, and guests can
switch between English, Bahasa Melayu and 中文. Item names show as you typed them in the menu.


![The guest page on a phone at table 4: the shop's menu with prices and an Add button for each item](images/en/guest-menu.jpg)

![The guest page: choosing iced and less sweet for a Teh Tarik, with a note for the kitchen, before adding it to the order](images/en/guest-item.jpg)

Guests never see costs, staff, devices or other tables. The page uses no cookies and loads
nothing from other websites: no outside fonts, scripts or analytics. The hub keeps no names or
phone numbers.

## Limits

To keep a shared or photographed code from flooding the kitchen, the hub limits:

- each address to 30 orders in 10 minutes, and 300 page loads a minute (guests on your Wi-Fi
  share one address);
- each table to 10 orders in 10 minutes, and 3 waiting for staff at once;
- each order to 20 lines of up to 20 each, with notes of up to 140 characters.

An address that tries more than 20 wrong codes in 10 minutes is refused for a while. Notes are
cleaned of control characters before they reach the printer.

## Showing only the guest page to the internet

Everything guests need is under `/guest/` and `/assets/`. With a hub in the shop, your proxy or
tunnel can expose only those paths, and keep the back office and the POS's API on the shop's
network. With Caddy:

```text
pos.kedai.my {
    @guest path /guest /guest/* /assets/*
    handle @guest {
        reverse_proxy 127.0.0.1:8080
    }
    respond 404
}
```

With a Cloudflare Tunnel, add the same paths as public hostname rules and leave the rest out.

## If something goes wrong

- **"This QR code doesn't work":** the code was replaced, or the shop switched between permanent
  and printed codes. Print the table's current code from the back office (or a new slip).
- **The back office says QR ordering needs an https:// address:** set `OPENKEDAI_PUBLIC_URL` to
  the hub's public `https://` address and restart it.
- **Moving the hub, or restoring a backup on a new machine:** table codes are made with a key in
  the hub's data folder, `guest-codes.key`. Copy it along with the data folder to keep the printed
  codes working; without it, print the table codes again.
