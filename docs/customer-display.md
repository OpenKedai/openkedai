# Customer display

A customer display is a screen facing the customer that shows the order as the cashier rings it
up: each item as it is added, the total, what to pay, the change, and the DuitNow QR to scan.
Customers can check their order before they pay, and the cashier doesn't have to turn the tablet
round.

Any screen with a web browser works: an old Android tablet or phone on a stand beside the till, an
iPad, a TV's browser, or a second monitor. Nothing is installed on it.

## What it needs

- **A [hub](hub.md).** The display gets the order from the hub, so a shop with a single POS and no
  hub can't have one yet.
- **The hub on the shop's network.** The till sends the display a small update for every change.
  On the shop's Wi-Fi this shows in a blink; a hub in the cloud works too, but each update then
  goes out over the internet and back.
- **One display per till.** A display follows one till. A shop with two tills that wants two
  displays pairs one with each.

## Set one up

1. Get a display pairing code, either:
   - on the till it will follow: **Settings → Customer display → Pair a display** (owners and
     managers); or
   - in the back office: **Devices → Add a customer display**, then choose the till.
2. On the display, open the hub's address followed by `/display` in its web browser, for example
   `http://192.168.1.20:8080/display`. Or scan the QR code next to the code with the display's
   camera: it opens the page with the code filled in.
3. Enter the code, give the display a name if you like, and choose **Pair**.

![Devices → Add a customer display in the back office: which till it follows, a QR code, the code K7QM-4TZP, the addresses to open on the display and how long the code works](images/en/office-display-pairing.jpg)

On the till, **Settings → Customer display** also lists the displays that follow it, with
**Remove**. The QR code there opens the address the till itself uses for the hub. A device without
a hub says one is needed there.

The display stays paired after a restart and shows the shop's name until the till starts an
order. It is listed under **Devices** as "Customer display · shows" and the till's name, where you
can rename or remove it. Removing it stops it at once; it then asks for a new code.

The till is chosen by staff when the code is made, never on the display, so a customer touching
the screen can't switch it to another till. To make a display follow a different till, pair it
again with a code for that till.

## What customers see

- **Between customers:** the shop's name and a welcome.
- **While the order is rung up:** the items, newest at the bottom and marked, with their
  quantities (a weighed item's weight, `0.346 kg`), options and discounts; then the subtotal,
  discount, service charge, SST (or "Includes SST" when prices include tax) and the total in large
  figures. A long order scrolls; the total
  always stays on the screen.
- **When paying:** the amount to pay in large figures (with "Part 2 of 3" for a split bill), then:
  - cash: the cash given and the change;
  - card: a note to pay on the card reader;
  - DuitNow QR: the shop's QR code (from **Shop settings → DuitNow QR image**) with the amount to
    enter, or, with an integrated QR payment, a QR code for the exact amount.
- **After paying:** a thank-you with the amount paid and the change, for 15 seconds.

The screen follows the till: while the cashier is in settings or the floor plan, it keeps showing
the order. Locking the till clears it.

![A customer display while an order is rung up: the shop's name, the items with the newest, 0.346 kg of Pisang Berangan, marked at the bottom, and the total large on a dark panel](images/en/display-order.jpg)

## Languages

The display uses the shop's receipt language, with the receipt's second language beneath when
one is set (**Shop settings → Receipt languages**), so it reads like the receipt. A customer can
tap the language button at the top to read their order in English, Bahasa Melayu or Chinese; the
display goes back to the shop's language when the order is done. Item names show as they are on
the menu.

## What it never shows

Only the till's current order: no other orders or tills, no staff names, no notes, no table, and
no customer details such as a phone number for pickup. The hub passes on only the order's lines,
the bill and the payment figures, and keeps nothing: the last update for each till is held in
memory and gone when the hub restarts.

A till sends nothing for the display until a display has been paired with it.

## When the connection drops

If the display loses the hub, it keeps showing the order for a minute (a Wi-Fi blip mid-sale)
with a small "Not connected" note, then goes back to the shop's name, so an old order doesn't stay
on a public screen. It catches up by itself when the hub is back. After the hub is updated, the
display loads itself again.

## Tips for the screen

- Turn off the screen's sleep: on Android, **Settings → Display → Screen timeout**, or **Stay
  awake** in developer options while charging; on an iPad, **Settings → Display & Brightness →
  Auto-Lock → Never**. With the hub on HTTPS, the page keeps the screen on by itself where the
  browser allows it.
- Keep customers in the page: on Android, use **App pinning** (Settings → Security); on an iPad,
  **Guided Access** (Settings → Accessibility). A kiosk browser app works too.
- Full screen, the theme and Unpair are in the display's menu: hold the top-left corner of the
  welcome screen for 3 seconds. The display stays light unless you choose **Dark** or **Same as
  the device** there, so it doesn't change when a tablet's night mode comes on.
