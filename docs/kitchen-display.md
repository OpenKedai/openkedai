# Kitchen display

Orders sent to the kitchen can show on screens in the kitchen, as well as printing or instead of
it. Any tablet, TV or computer with a web browser works. Each screen shows one station, such as
Grill or Drinks. Cooks tap **Done** when food is ready.

The kitchen display needs a [hub](hub.md): screens get orders from it over the shop's network.

## Set up stations

In the back office, open **Kitchen** and choose **Add station**:

- **Name:** what the kitchen calls it, for example `Grill`, `Wok` or `Drinks`.
- **Categories:** the menu categories it cooks. Leave them all unticked to show every item, for
  example on the pass, or in a small kitchen with one screen.
- **Amber after** and **Red after:** how many minutes a ticket can wait before it turns amber, then
  red. The defaults are 10 and 20 minutes.
- **Clear tickets when the order is paid:** for shops where guests pay after eating, so a ticket
  the kitchen forgot to finish leaves the screen once the table pays. Leave it off if guests pay
  before the food is cooked, or every ticket would leave the screen at Charge.

A new station leaves out orders sent more than 10 minutes before it was added, so stations set
up mid-day don't fill with the morning's tickets.


![The back office's Kitchen page: the Drinks and Kitchen stations with their categories and timings, and the address to open on a kitchen screen](images/en/office-kitchen.jpg)

Once a shop has a station, the POS sends orders to the kitchen even on a device without a kitchen
printer.

## Set up a screen

1. On the kitchen tablet or TV, open the hub's address followed by `/kds` in a web browser, for
   example `http://192.168.1.20:8080/kds`. The Kitchen page in the back office shows the address.
2. Get a pairing code: in the back office, **Kitchen → Get a pairing code** (or **Devices → Pair a
   device**), or on a POS, **Settings → Hub**.
3. Enter the code on the screen, and give the screen a name.
4. Choose the screen's station.


![A new kitchen screen at /kds, asking for a pairing code and a name for the screen](images/en/kds-pair.jpg)

The screen stays paired after a restart. It shows in the back office under **Devices**, where you
can remove it.

For a kitchen screen, it helps to turn off the tablet's sleep, and to use **Menu → Full screen**.
On a TV, or a screen read from across the kitchen, choose a bigger **Menu → Text size**.

## Using the screen

Each order sent to the kitchen is a ticket, oldest first. Like a printed ticket, it shows:

- the table, or Takeaway or Delivery;
- the order's short number and when it was sent;
- who sent it;
- the items for this station, with modifiers, notes and seats;
- order fields meant for the kitchen, such as a pager number.

The time at the top counts up. The top of the ticket turns amber, then red, as it waits.


![The Kitchen station's screen: seven tickets, oldest first, each with its table, order number, time sent, who sent it and its items; the two oldest are red and one is amber](images/en/kds-tickets.jpg)

- **Done** moves the ticket to the **Done** tab. Every screen of the station sees it at once.
- **Recall** on the **Done** tab brings a ticket back.
- A voided item stays on its ticket, struck through and marked VOID, so the kitchen stops cooking
  it. A ticket with nothing left to cook moves to the **Done** tab by itself, marked "Nothing to
  cook".
- If items move to another table after the kitchen has them, the ticket marks them MOVED, and a
  new ticket for the other table says where they came from.

A short beep sounds for each new ticket, once someone has tapped the screen. Turn it off under
**Menu**, where you can also change the screen's language, theme, text size and station. The screen
is dark unless you choose **Light** or **Same as the device** under **Theme**: a dark screen
glares less in a kitchen.

## If the screen loses the hub

The screen turns its badge red and says since when it isn't connected:

- **What still works:** it keeps the tickets it had, and tickets you finish are kept and sent when
  the hub is back.
- **What waits:** new orders show again once the hub is back.

Kitchen printers keep printing whatever happens to the hub, so a shop that can't do without
tickets during an outage should keep one.

## Things to know

- Tickets stay on the screen for 12 hours after they were sent.
- The **Done** tab shows the last 20 tickets finished.
- Kitchen printers print every kitchen item; they don't follow stations.
