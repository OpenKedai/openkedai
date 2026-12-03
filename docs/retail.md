# Selling goods: barcodes, scanners and product import

OpenKedai works for shops that sell goods off a shelf, such as a convenience store, a bakery
counter or a kedai runcit, as well as for cafés and restaurants. A shop's register has no tables
and no order types: you find items by barcode or by name. Products can have a SKU and barcodes,
you can import thousands of them from a spreadsheet, and some items can be priced at the till.
Shops can also keep count of [stock](stock.md), with variants such as sizes and colours.

> Status: alpha. Camera scanning and keyboard barcode scanners have been checked in a browser
> build only so far; they still need checking on phones and tablets.

## The shop register

Each shop has a **kind of register**: **Restaurant or café** (the default) or **Shop**. Set it in
the back office under **Shop settings → Register → Kind of register**.

On a Shop:

- the register opens every order as a retail sale, with no table, order type or floor plan;
- new items start without service charge and without a kitchen ticket, and with the tax code for
  goods (see [Tax on goods](#tax-on-goods));
- reports show these sales on the **Retail** row of **By order type**.

You can still tick **Print in the kitchen** on an item, for example a cake ordered at a bakery's
counter, and you can switch service charge on for **Retail** in **Shop settings → Service charge**
if your shop charges one.

A shop with a café counter and a retail till can set the shop to one kind and change a single
device to the other in that device's own settings.


![The shop register on the counter tablet: Search or scan, Qty, Check price and Custom amount above the goods by category, some marked Low or Below zero, and four scanned items in the cart](images/en/pos-shop-register.jpg)

## SKUs and barcodes

Every item can have:

- a **SKU**: your own code for it, up to 40 characters. Capitals and small letters count as the
  same, so `milo-1kg` and `MILO-1KG` are one SKU. Two items can't share a SKU.
- any number of **barcodes**. Two items can't share a barcode.

To add barcodes in the back office, open the item under **Menu**, click in **Barcodes** and type
the code, then press Enter. A USB barcode scanner works too: it types the code and presses Enter
for you. Remove a code with the × on its chip.

Codes are tidied up the same way everywhere, so a scan always finds the item:

- Spaces are dropped.
- Codes of 8, 12, 13 or 14 digits are EAN or UPC barcodes, and their last digit (the check digit)
  must be right. A wrong check digit usually means a mistyped number; the back office says so.
- A 12-digit UPC-A is stored as 13 digits with a leading zero, which is how EAN-13 scanners read
  it: `036000291452` shows as `0036000291452`. An EAN-8 sent with zeros in front, as a longer
  number, is found as its 8 digits.
- Any other code, such as your shop's own labels, is kept as typed (up to 48 letters, digits and
  symbols).

If you give an item a barcode or SKU that another item has, the back office tells you which item
has it. Deleting an item frees its barcodes for another item.

Two devices that are offline at the same time could each give the same SKU to a different item.
The **Menu** page then lists the shared SKUs at the top, and marks each item with
**Same SKU as another item**, so you can fix them. Barcodes can't end up shared: the first change
to reach the hub keeps the code.

The **Search items** box on the **Menu** page finds items by name, SKU or barcode.


![An item in the back office's Menu: its price, tax code NT, category, SKU MILO-1KG and two barcodes, one of them a UPC-A shown as 13 digits](images/en/office-item-codes.jpg)

## Prices at the till

Tick **Price at sale** on an item that has no fixed price, such as fruit sold by the bag or a
repair. The till then asks for the price each time it's sold. The price you enter on the item
becomes a suggestion, and you can leave it empty.

**Shop settings → Register → Who may enter prices at the till** decides who may type prices, for
these items and for custom amounts: **Cashiers and up** (the default), **Managers and up**, or
**Owners only**.

QR ordering leaves items priced at sale off the guests' menu.

## Items sold by weight or length

An item can be sold by the kilogram (`kg`), the litre (`l`) or the metre (`m`) instead of by the
piece: prawns at RM12.90/kg, cooking oil from a drum, fabric at RM8.00/m. Set **Sold by** on the
item; its price is then the price for one kilogram, litre or metre. An item sold by weight or
length can't also be priced at sale.

In the back office, open the item on **Menu** and choose **Sold by**: **The piece**, **Kilogram
(kg)**, **Litre (l)** or **Metre (m)**. The price field becomes **Price per kg** (or l, or m),
**Price at sale** is switched off, and **Tare** shows, typed in the item's unit. Every item also
has a **Scale code** field, since a scale's price label can be for an item sold by the piece too
(see [Scale labels](#scale-labels)). The menu list shows the price per unit, like `RM12.90/kg`,
and the scale code under the name.

- **Quantities.** The till asks for the weight or length each time, in the item's unit, to three
  decimals: `0.346` is 346 g. A comma works as the decimal point too (`0,346`). The most on one
  line is 1,000 kg, l or m.
- **Tare.** An item can have a tare, in its unit (`0.015` for a 15 g tub). When the cashier weighs
  the item in its container, the tare is taken off.
- **Rounding.** The line costs the price per unit times the quantity, rounded once to the sen,
  half up: 0.346 kg at RM12.90/kg is RM4.4634, so RM4.46; 0.250 kg at RM9.98/kg is exactly
  RM2.495, so RM2.50. Discounts, SST, service charge and cash rounding then work as on any line.
- **Splits.** On a bill split by items, a weighed line is one item: one part pays for all of it,
  or the parts share it equally.
- **Refunds.** Part of a weight can be given back (0.100 kg of the 0.346 kg). Each refund gives
  back its share of what the line cost, and the last one gives back exactly what is left.
- **Receipts and kitchen tickets.** A receipt prints the item's name and amount, then the
  quantity and price per unit under it: `0.346 kg x RM12.90/kg`. A kitchen ticket prints
  `0.850 kg Ikan siakap`. Unit symbols are the same in every language.
- **Reports and exports.** Products sold count pieces and weights apart, and the lines export has
  a `unit` column with quantities like `0.346`. Sales by staff count a weighed line as one item.

QR ordering leaves items sold by weight or length off the guests' menu: a guest can't weigh.

## Scale labels

Shop scales print labels with a barcode that carries the item and its price or weight: EAN-13
codes starting with 20 to 29. **Scale labels** tells the till how your scales print them, with one
rule per first two digits (up to 10 rules). It is in the back office under **Shop settings**, and
in the POS under **Settings → Scanner** for owners and managers:

- **Starts with**: `20` to `29`, as set on the scale.
- **Carries**: the label's **price** or its **weight**.
- **Layout**: where the item number and the value sit in the 13 digits. `P` is the prefix, `I`
  the item number, `V` the value, `C` the check digit, and `X` a price check digit some scales add
  (read and ignored). Three layouts are offered: `PPIIIIIVVVVVC` (the usual one),
  `PPIIIIXVVVVVC` and `PPIIIIIIVVVVC`.
- **Decimals**: how many digits of the value come after the point: 0 to 2 for a price (2: sen),
  0 to 3 for a weight (3: grams).

Give each item its **scale code**, the item number set on the scale (1 to 999999; `01234` on a
label finds 1234). A scale code belongs to one item, like a barcode: the item form refuses a code
another item has and names that item, and the menu list flags items that share one (two devices
offline can do that). The menu's search box finds an item by its whole scale code.

With no rules, scale labels are off and every barcode is looked up as a product code. Each rule
shows how a value of 12345 reads with its decimals (`12.345`, or `RM123.45`). Under the rules,
**Try a barcode** reads a label you type or scan the way the till would, with the rules on the
screen, before you save them: for example `Scale code 1234: Prawns, 0.346 kg × RM12.90/kg =
RM4.46`, or that no item has that scale code yet, or that the code isn't a scale label at all.
Scan a label from each of your scales here when you set them up.

![Shop settings → Scale labels in the back office: a rule for labels starting 21 that carry a price with 2 decimals and one for 22 that carry a weight with 3 decimals, each with its layout and how a value of 12345 reads](images/en/office-scale-labels.jpg)

When a code is scanned, the till looks for an item with that exact barcode, then for that SKU,
and only then reads it by the scale rules. So a barcode of your own that starts with 2 still finds
its item, and codes starting `040` to `049` (codes a shop prints for its own products) are never
read as scale labels.

- A **weight label** adds a line of the item at its price per unit and the label's weight. A
  weight label for an item sold by the piece is refused, in words.
- A **price label** adds the item once, at the label's price: the label is what the customer saw.
  When the label and the item's price per unit disagree, the label wins.
- Scanning the same label twice adds two lines: each weighing is its own.

## Importing products from a spreadsheet

In the back office, open **Menu → Import** and choose a CSV or Excel (`.xlsx`) file. Nothing is
saved yet: the hub reads the file and shows what each row would do. A file in the columns below
is read as it is; another system's export (StoreHub, Loyverse, Square, Shopify and others) or any
other spreadsheet is mapped to them first: see
[Importing products from another system](importing.md).

- The counts at the top say how many items are new, will be updated, are unchanged, and have
  errors, and which categories will be created.
- Rows with errors show first, each with its line number in the file and what's wrong in words.
  The preview shows 100 rows at a time.
- **Import N items** works only when no row has an error. Fix the rows in your spreadsheet, save
  it as CSV again and choose it again.
- If someone changes the menu between the preview and the import, the import stops and asks you
  to check the file again, so nothing is overwritten by surprise.

Every row is saved, or none is. Devices get the new items as soon as the import is done.


![The import preview: 4 new, 1 to update and 2 with errors, the rows with errors first, each with its line and what's wrong, and Import turned off](images/en/office-import-preview.jpg)

### The CSV file

The first row names the columns, in any order. Only `name` is needed.

| Column | What goes in it |
| --- | --- |
| `id` | The item's id, as the export writes it. Leave it empty for new items. |
| `name` | The item's name, up to 100 characters. |
| `category` | The category's name. A category that doesn't exist yet is created. |
| `price` | The price, like `12.90`, with prices as your menu shows them (with or without tax, as set in **Shop settings**). Needed for a new item unless it's priced at sale. |
| `tax_code` | A tax code, such as `SR6` or `NT`, as the item form lists them. Empty gives the shop's default for new items. |
| `sku` | The SKU, up to 40 characters. |
| `barcodes` | One or more barcodes, separated by `\|`, `;` or spaces; up to 20 per item. |
| `open_price` | `yes` if the item is priced at sale. |
| `service_charge` | `yes` or `no`. |
| `send_to_kitchen` | `yes` or `no`. |
| `unit` | `kg`, `l` or `m` for an item sold by weight or length; `each` for one sold by the piece. |
| `tare` | The tare in the item's unit, like `0.015`; `0` for none. |
| `scale_code` | The item number on the shop's scale, 1 to 999999. |
| `track_stock`, `low_stock`, `stock`, `cost`, `parent`, `variant_label` | Stock tracking, opening stock, cost and variants: see [Stock](stock.md#importing-and-exporting). |

How a row finds its item: by `id` if the row has one, otherwise by `sku`, otherwise the row adds a
new item. On an existing item, an empty cell keeps what the item has, so a file with only `sku`
and `price` columns updates prices and nothing else. (To clear a SKU, barcodes, a category or a
scale code, use the item's form.)

Yes and no can also be written `true`/`false`, `y`/`n` or `1`/`0`.

An example:

```csv
name,category,price,tax_code,sku,barcodes,open_price
Milo Tin 1kg,Minuman,18.90,NT,MILO-1KG,9556001000019,no
Biskut Kelapa 200g,Biskut,3.50,,BK-200,0400000000015|0400000000022,no
Gula Kasar,Barang runcit,,NT,GULA,,yes
```

Save a CSV file as UTF-8: in Excel choose **Save As → CSV UTF-8 (Comma delimited)**; in Google
Sheets choose **File → Download → Comma-separated values**. (Other encodings and Excel workbooks
work too: see [Importing products from another system](importing.md).) A file separated by `;` (common in
Excel set up for Malay or European formats) works too, and there `12,90` reads as 12.90. In a
comma-separated file a comma in a price only groups thousands (`1,234.50`); `12,90` there is
refused rather than read as 1,290. Up to 10,000 rows in a file, and up to 10,000 items in a shop.

### Excel and long barcodes

Excel treats a long barcode as a number and shows it as `9.55601E+12`, losing digits when the file
is saved. The import refuses such a value and names the line. Excel also drops zeros at the start
of a code: when that code, without its zeros, is one the item already has (or a SKU like `007`
saved as `7`), the import keeps the item's code as it was. To keep barcodes as they are,
select the barcode column, choose **Format Cells → Text** before typing or pasting the codes, or
import the CSV with **Data → From Text/CSV** and set that column to Text.

### Exporting

**Menu → Export** downloads every item as a CSV file with the same columns, prices like `29.90`,
barcodes separated by `|` and yes or no. Export, change prices or add rows in your spreadsheet,
and import the file again: rows you didn't change show as unchanged.

## Tax on goods

A new item on a Shop starts with the tax code for goods. In Malaysia that's `NT`
(not taxable), until we have advice on the tax treatment of goods in small shops; a shop that
isn't registered for SST sells everything as `NT` anyway. If your shop is registered for SST,
check each item's tax code with your tax adviser, and change it on the item or in the import's
`tax_code` column.

## At the till

### Setting up a shop register

When you set up a new device, **What do you sell?** offers **Food and drinks** or **Goods in a
shop**. A shop starts with prices that include tax and, if you keep the sample, a few goods with
barcodes. You can change it later in the POS under **Settings → Shop → Kind of register**, where
**This device** can also follow the shop (**Same as the shop**) or be a **Restaurant or café** or a
**Shop** on its own. **Who may enter prices at the till** is there too.

The shop register has no order types, table number, floor plan or QR orders button. Its top bar
keeps **Open orders**, your name and, on phones and tablets, **Scan**.

### Finding items

Type in **Search or scan** above the items. It finds items by:

- **name**: every word you type must start a word of the name, so `kopi o` finds "Kopi-O Kaw".
  Capitals and accents don't matter (`cafe` finds "Café Latte"). Chinese names match anywhere in
  the name, so `咖啡` finds "白咖啡 3合1";
- **SKU**, typed whole, in capitals or not;
- **barcode**, typed whole: a 12-digit UPC-A finds the item stored with 13 digits.

An exact SKU or barcode comes first, then names that start with what you typed. Up to 50 items
show; type more to narrow them down. Search stays quick with thousands of items, because it runs
on the device, without the hub or the internet.


![Searching for "milo" on a phone: Milo Tin 1kg and Milo Kotak 200ml, each with its SKU, how many are in stock and its price](images/en/pos-shop-search.jpg)

On the shop register, tapping an item adds one. Tapping it again adds one more on the same line.
The café register keeps its search behind the magnifying glass before the categories, and
tapping an item there opens its options as before.

### Scanning barcodes

- **Typed:** type the code in **Search or scan** and press Enter. The item is added and the
  search clears.
- **With a USB or Bluetooth scanner:** scan with no field selected; see
  [Keyboard barcode scanners](#keyboard-barcode-scanners) below.
- **With the camera:** tap **Scan**. The camera shows in a strip over the items; point it at a
  barcode. EAN-13, EAN-8, UPC-A and Code 128 barcodes are read. Holding a barcode in view adds
  the item once; take it away and scan it again to add one more. Tap **Stop scanning** when you're
  done. The first time, the device asks to use the camera; if you said no, allow it in the
  device's settings.

A scan of the same item adds to its last line, unless that line has options, a note, a seat, a
discount or was already sent to the kitchen; then a new line starts.

A code no item has shows **No item has barcode …**. Owners and managers can tap **Add item** to
make a new item with that barcode filled in.

### Keyboard barcode scanners

A USB or Bluetooth barcode scanner that types like a keyboard works on the register without
setup: with no field selected, scan a barcode and its item is added, just as with the camera. Scan
into the search field and the code goes in as text and is looked up when the scanner presses
Enter; in any other field the code is just text. The register tells a scanner from someone typing
by speed: keys typed at a person's pace go into the search instead. Each device has its own
settings under **Settings → Scanner**: switch the scanner off, choose how each code ends (Enter,
Tab or nothing), allow more time between keys for a slow Bluetooth scanner, or remove characters
the scanner adds before or after each code. Scan into **Test the scanner** to see what was read.
On an iPad or iPhone, the on-screen keyboard stays hidden while a scanner is connected; most
scanners have a button or setting that brings it back.

A scan while a window is open over the register (an item's options, a price, a cart line) is
ignored: close it and scan again. Set the scanner to a US keyboard layout.

### Prices at the till

Adding an item ticked **Price at sale** asks for its price, with the suggested price filled in.

**Custom amount**, beside the search (under it on a phone, with **Qty** and **Check price**),
sells something that isn't on the menu: type the price,
an optional description (the receipt shows "Custom amount" without one) and choose its tax code.
A custom amount never prints in the kitchen.

Both follow **Who may enter prices at the till**. Staff below that role are told to ask a
manager or the owner. A price must be above zero and at most RM100,000, written with a dot for
the sen (`3.50`).

### Weighing items

Tapping, searching or scanning an item [sold by weight or length](#items-sold-by-weight-or-length)
opens its weight sheet, on the shop register and the café register alike. It shows the price per
unit (`RM12.90/kg`); type the weight in the item's unit, `0.346` or `0,346`, and the button shows
what the line will cost before you add it. For an item with a tare, **Weighed with the container**
is on: type what the scale shows and the container is taken off (the net weight shows under the
switch). Turn it off when you weighed the item alone. Zero, more than 1,000, more than three
decimals and a weight no more than the container are refused, in words. An item with options
asks its weight first, then its options.

![The weight sheet for Udang Putih on the counter tablet: RM12.90/kg, 0.361 typed as the weight, Weighed with the container (−0.015 kg) switched on, = 0.346 kg under it, and Add RM4.46](images/en/pos-weight-sheet.jpg)

Items sold by weight show their price per unit on the register and in search results. In the
cart and on the receipt a weighed line shows its name, then `0.346 kg × RM12.90/kg`; the phone's
**View order** counts it as one item. Tap the line to change its weight. To set an item up, open it
in **Settings → Menu**: **Sold by** (Piece, Kilogram, Litre or Metre), the price per unit, the
**Tare** in the item's unit and the **Scale code**.

Scanning a [scale label](#scale-labels) adds its line straight away, with no weight sheet. A
label whose scale code no item has shows **No item has scale code …**; a weight label for an item
sold by the piece says so. Scanning an item sold by weight again never adds to its last line.

- **Moving items** to another order moves a weighed line whole: a switch instead of a count.
- **Splitting by item**, a weighed line is one row: give it to one part, or **Share** it.
- **Refunds** ask **How much to refund** for a weighed line, in its unit, with **All** for what is
  left.

The POS can't read a scale over a cable yet: weigh on the scale and type the weight, or use the
scale's labels.

### Quantities

To add several of the same item at once, give the quantity first:

- **Typed:** type `3*` (or `3×`) in **Search or scan**, then scan the item, tap it, or type its
  code after the star (`3*0400100000014`) and press Enter. `3*milo` lists the Milo items; tapping
  one adds three. With a keyboard scanner, type `3`, `*` and scan, with no field selected.
- **On the screen:** tap **Qty**, enter the number on the pad and tap **Set**.

**Next item × 3** shows under the search until the next scan or tap uses it; tap its **×** to cancel.
A quantity is for one item, 1 to 999, whole. `3x` is not a quantity, because SKUs like `3X` are
common. An item that asks for its price or its options opens with the quantity set.

An item [sold by weight or length](#items-sold-by-weight-or-length) and a
[scale label](#scale-labels) refuse a quantity: the till says so and clears it, so a slip can't
turn a quantity into kilograms. Weigh the item, or scan each label.

### Checking a price

Tap **Check price** (anyone may). While it is on, a strip under the search says so, and every scan
or tap shows the item's card instead of adding it: the price large (per kilogram for an item sold
by weight), its tax, category, SKU and barcodes; a scale label's card also shows that label's
weight or price, and an item that tracks [stock](stock.md#at-the-till) shows how many are in
stock. The next scan replaces the card. **Add to order** sells it (with any quantity you
gave first) and ends the check; **Done** ends it without adding anything. Nothing is written while
checking.

![Check price on the shop register: the strip saying scans and taps add nothing, and Milo Tin 1kg's card with RM18.90 large, No tax, its category, SKU, barcode, In stock: 17 and Add to order](images/en/pos-price-check.jpg)

### Stock and variants

A tracked item's tile shows **Low** or **Out**, and search results say how many are in stock. An
item with variants is one tile that opens the choice of its variants; a variant's own barcode adds
it straight away. Receiving, adjusting, stock takes by scanning and refunds back on the shelf are
in [Stock → At the till](stock.md#at-the-till).

### Finding a sale from its receipt

Receipts carry a barcode (see [Printing](printing.md#barcodes-on-receipts)). Scan it at the
register, with the camera or a keyboard scanner, or type its code in the search, and that sale's
receipt opens, on the part of a split bill it names. From there **Print receipt** reprints it, and
owners and managers can **Refund**.

The till looks only in what it holds: a sale paid at another till of a shop with a hub is there
once both tills have synced. If not yet, the till says which till took it and offers **Sync now**;
then scan again. On a device without a hub, a code from another till isn't a sale of this shop.

The code doesn't name the shop, only the till, the date and the day's count. A receipt from
another shop that uses OpenKedai, with the same till number, date and count, opens this shop's
sale of that number, so look at the items and the total on screen before refunding.

Without the receipt's code (an older receipt, or a till numbered above T999), use **Open orders →
Paid today** and type the receipt number in its search: `42`, `0042`, `T2-0042` or the whole
`KL1-T2-0042/2`. It looks back 90 days and lists each match with its date and total. A receipt
code scanned or typed there opens its receipt at once.

### Labels and shop-made barcodes

**Print labels**, in the menu under your name, prints shelf labels on this device's receipt
printer: the name, the price, "Incl. SST" when the price includes tax, the barcode and its digits,
and the SKU. An item sold by weight prints its price per unit (`RM12.90 / kg`). Choose:

- **One item**: search for it or scan it. **Print label** on an item in **Settings → Menu** opens
  this with the item chosen;
- **A category**; or
- **Changed since the last print**: items whose price, name or barcodes changed since this device
  last printed labels (all items the first time).

Then the number of **Copies** (1 to 99 each) and the printer. Labels go out ten at a time, so a
paper jam reprints little. Anyone may print labels.

Goods without a maker's barcode (bread, repacked rice, loose screws) can get one the shop makes:
**Generate** beside an item's barcodes in **Settings → Menu**, or **Give them barcodes** on the
labels screen for the items chosen that have none (owners and managers). These are EAN-13 codes
starting `040` to `049`, a range GS1 keeps for codes used inside a shop, so they never clash with a
maker's barcode or a scale label (`20` to `29`). Each till makes codes from its own block, by its
number (`T2` makes `04002…`), so two tills offline never make the same code; the back office makes
`04000…`. A till numbered above T999 can't make them; use the back office. Sync a till before
reinstalling it, so the codes it made are on the hub.

### Receipts

A retail sale's receipt has no order type or table line. Everything else, including the SST
summary and cash rounding, is as on any other receipt.
