# The back office

The back office is a website for owners and managers, served by the hub on the same address
and port as everything else (for example `http://192.168.1.20:8080`). Use it on a laptop or a
phone to set up a shop, edit the menu and staff, change shop settings, pair and remove devices,
and see sales.

A POS device on its own (single-device mode) has no back office; its owner does all of this in
the app's Settings. Move the shop to a [hub](hub.md) to use the back office.

> Status: alpha. In English, Bahasa Melayu and 简体中文: choose a language below the sign-in
> form, or under **Account** once signed in.

## Getting in

There are three ways to sign in for the first time:

- **A new shop.** Open the hub's address in a browser and choose **Set up a new shop**. The
  wizard asks for the hub's setup code (printed in the hub's log when it starts, or set with
  `OPENKEDAI_SETUP_CODE`), then the shop's name, SST registration and service charge, your name
  and POS PIN, and an email and password. It ends on the pairing page, ready for the first POS
  device.


![The Set up a new shop wizard, step 2 of 4: the shop's name, address, phone, SST registration number, menu prices and service charge](images/en/office-setup-wizard.jpg)
- **A shop moved to the hub from its POS device.** On that device, signed in as an owner or
  manager, go to **Settings → Hub → Back office → Get a sign-in code**. In the browser, choose
  **I have a code from the POS**, enter the code, and choose an email and password. The code
  works once, for 30 minutes.
- **A manager.** An owner opens **Staff**, picks the manager and sets an email and password for
  them.

**Forgot your password?** Get a new code from a POS device as above. It sets a new password and
signs you out everywhere else.

One account can run several shops on the same hub: **Account → Add another shop** runs the
wizard again, and **Switch shop** moves between them.

Only owners and managers can sign in. Making someone a cashier, or removing them from the staff,
closes the back office for them at once.

## What's in it

| Page | |
| --- | --- |
| **Reports** | Sales for a day or a period: totals, average order, by payment (including plugin payment types), by order type, SST by code, by staff, by item, by day. CSV exports of orders, items sold, payments with refunds, and sales by staff |
| **Shifts** | Every device's shifts, newest first, with each X- or Z-report: sales, payments, cash drawer, counted cash and the difference |
| **Staff hours** | Clock-ins and clock-outs from the POS by staff member and day, what's missing, fixes, and a CSV for payroll (see [Staff hours and sales by staff](staff-hours.md)) |
| **Menu** | Items with price, tax code, category, service charge, kitchen printing, modifier groups, SKU, barcodes, price at sale, and how they're sold (by the piece, or by weight or length, with tare and scale code); stock tracking, low stock level, cost and variants; search by name, SKU, barcode or scale code; import from CSV or Excel (other systems' exports too) and export as CSV; categories with colours; modifier groups and their prices |
| **Tables** | Areas (Indoor, Patio…) and the tables in them, with their seats, for the floor plan on the POS |
| **Kitchen** | Kitchen display stations and the categories each shows; how to set up a screen |
| **QR ordering** | Switching QR table ordering on, pausing it, the tables' QR codes, and whether guests' orders reach the kitchen without staff confirming (see [QR table ordering](qr-ordering.md)) |
| **Payments** | The shop's own payment types, such as Maybank card, with whether the cashier types an approval code and the card's last 4 digits |
| **Staff** | Names, roles and POS PINs; who can sign in to the back office |
| **Shop settings** | Name, receipt code, address, kind of register (restaurant or café, or shop) and who may enter prices at the till, scale label rules, SST number, menu prices with or without tax (per order type), service charge, cash rounding, blind close, receipt header and footer, receipt and kitchen ticket languages, DuitNow QR image |
| **E-invoicing** | The business details a MyInvois e-invoice names as the supplier, and how each tax code is reported (see [E-invoicing](e-invoicing.md)) |
| **Devices** | Pair a device with a QR code or a code, add a [customer display](customer-display.md) for a till, rename devices, remove a device |
| **Plugins** | Installed plugins, their settings, and a way past an event a plugin keeps failing on |

Changes to the menu, tables, staff and settings reach every device at once, or as soon as it's
back online. Reports are worked out from the shop's sales as stored on the hub, so a device that is
offline shows up once it has synced. A sale counts on the day it was closed on its device, by
that device's clock.

![The back office's Reports page for today: sales, orders, average order and money collected, then net sales and the payments by method](images/en/office-reports.jpg)

Deleting a menu item, category or modifier group hides it; past receipts keep their own copy of
names and prices.

## Product codes, import and export

Each item on **Menu** can have a **SKU** (your own code) and any number of **barcodes**. Type a
barcode into **Barcodes** and press Enter, or scan it with a USB scanner, which presses Enter by
itself. The back office checks each code as the till will read it: a 12-digit UPC-A shows as 13
digits with a leading zero, a wrong check digit is refused, and a barcode or SKU that another item
has is refused with that item's name. **Price at sale** makes the till ask for the price each time
the item is sold. The search box finds items by name, SKU, barcode or scale code, and items that
share a SKU or a scale code are flagged.

**Sold by** makes an item sold by the kilogram, litre or metre instead of by the piece: its price
is then per unit (the list shows `RM12.90/kg`), with a **tare** in the item's unit and the
**scale code** the shop's scale prints on its labels. **Shop settings → Scale labels** tells the
tills how your scales print labels (one rule per first two digits, 20 to 29; off until you add
one), and **Try a barcode** shows how a label would be read before you save. Reports show
weights with their unit (`0.850 kg`). See [Selling goods](retail.md#items-sold-by-weight-or-length).

**Menu → Import** adds or updates many items from a CSV or Excel file. It recognises the export
files of several other systems (StoreHub, Loyverse, Square, Shopify, Lightspeed, Zettle,
EasyStore, iREAP, WooCommerce and Odoo) and lets you say what each column of any other file
holds. It shows a preview first, with what each row would do and any errors in words, and imports
only a file with no errors, all rows or none. **Menu → Export** downloads the menu in OpenKedai's
own format, ready to change and import again. The columns, an example and tips for Excel are in
[Selling goods](retail.md#importing-products-from-a-spreadsheet); other systems' files in
[Importing products from another system](importing.md).

## Stock

The **Stock** page lists the items that track stock with what's on hand, their low stock level,
cost and value, filtered to low, below zero or all, with the stock value in total. From it you can
receive goods (with a cost per line, which becomes the item's cost), adjust stock with a reason,
count on the page or take stock from a CSV file (with a preview of the differences before anything
is saved), see each item's movements with who, when and why, and export levels and movements as
CSV. On **Menu**, an item gets **Track stock** (asking how many you have now), a **low stock
level**, a **cost**, **Variant of** and **Make variants**; the menu list shows variants under their
parent and what's on hand. **Shop settings → Stock** has the till's out-of-stock notice and who may
receive, adjust and count. Costs are only ever on the hub and in the back office, never on
cashiers' devices. See [Stock](stock.md).

## Kind of register

**Shop settings → Register** sets the **kind of register**: **Restaurant or café**, or **Shop**. A
shop's register finds items by barcode or search and opens every sale as **Retail**, with no
tables or order types, and new items start without service charge or a kitchen ticket. **Who may
enter prices at the till** decides who may type a price for an item priced at sale or a custom
amount. See [Selling goods](retail.md).


![The back office's Shop settings: the shop's name, receipt code, address and phone, the kind of register and who may enter prices at the till, then tax and prices](images/en/office-shop-settings.jpg)

On **Reports**, **By order type** lists only the order types that had orders in the period.

## Tables

The **Tables** page sets up the shop's floor plan. Group tables into areas, such as Indoor or
Patio, or leave a table in no area. Each table has a name, printed on receipts and kitchen
tickets as it is (for example `5` or `P2`), and a number of seats, used when a bill is split by
seat. Two tables can't share a name.

An area with tables in it can't be deleted until its tables are moved or deleted. Renaming or
deleting a table doesn't change orders already taken: they keep the table's name as it was.
Devices get the changes at once.

## Kitchen

The **Kitchen** page sets up the [kitchen display](kitchen-display.md). Each station has a name,
the menu categories it shows (none means every item), and how many minutes a ticket waits before
it turns amber, then red, and whether paid orders' tickets leave the screens by themselves (for
shops where guests pay after eating). Two stations can't share a name. The page also gives the
address to open on a kitchen screen, and a pairing code for it.

## Payments

The **Payments** page lists the shop's own payment types, for example *Maybank card* or
*DuitNow (Maybank QR)*. Each counts as card, DuitNow QR, e-wallet or other in reports and the cash
count, and can ask the cashier for the approval code and the card's last 4 digits. Card readers
and QR codes for the exact amount are set up under **Plugins**: see [Payments](payments.md).

## Languages

The back office speaks English, Bahasa Melayu and 简体中文. Choose yours under **Language** on the
sign-in page or on **Account**; it changes at once and is remembered in that browser. Each POS
device chooses its own language too, on the PIN pad or in **Settings → Language**.

The back office follows the device's light or dark setting. To keep it light or dark, choose
under **Theme**, beside the language on the sign-in page or on **Account**; that browser
remembers it. The POS app does the same on each device: it follows the device's setting unless
you choose Light or Dark under **Settings → Language → Theme** on that device.

![The back office's Stock page in the dark theme: dark brown cards on a darker page, amber Receive button and the low and below-zero counts in colour](images/en/office-stock-dark.jpg)

What prints is set for the whole shop in **Shop settings → Receipt**:

- **Receipt language:** the language receipts print in.
- **Second language:** optional. Labels such as Total then print in both languages ("Total /
  Jumlah"), and so do labels before a value ("Receipt / Resit K1-0042"). Tax lines, which
  hold several numbers, stay in the first language.
- **Kitchen ticket language:** for the kitchen; by default the same as receipts.

Item names print as you typed them. To show a dish in two languages, put both in its name, for
example "Char Kuey Teow 炒粿条".

## Adding a customer display

With a hub, a screen facing the customer can show a till's order as it is rung up. On **Devices**,
choose **Add a customer display**, pick the till it should follow, and enter the code on the
display at the address shown (the hub's address followed by `/display`), or scan the QR code with
it. The display is then listed as "Customer display · shows" and the till's name. See
[Customer display](customer-display.md).

## Removing a device

On **Devices**, pick the device and choose **Remove**, or on another POS device go to
**Settings → Hub → Devices**. The device stops syncing at once and shows **Removed from hub**.
It keeps selling on its own, and its sales wait on it. To bring it back, give it a new pairing
code: on the removed device, **Settings → Hub** asks for one. Its waiting sales go up to the hub
then.

A device can't remove itself, so a shop never locks itself out by accident.

## Security

- Passwords are at least 8 characters and are stored only as a hash (scrypt).
- Signing in sets a cookie that lasts 30 days from last use. Signing out, or changing the
  password, ends it.
- Too many wrong passwords or codes from one address, or for one email, are refused for a while.
- On a shop network without HTTPS, anyone on the same network could watch the traffic. To use
  the back office over the internet, put HTTPS in front of the hub (see [Running a hub](hub.md)).
