# Stock

OpenKedai can keep count of what's on your shelves: goods you receive, what you sell and refund,
things that break or go missing, and stock takes. It works on every till without the internet,
and every till and the hub come to the same counts once they have synced. A café that doesn't
track stock sees no change.

> Status: alpha. The back office's stock pages and the tills' stock screens are built; they
> haven't been tried in a shop yet.

## What tracking stock does, and what it doesn't

Tracking is switched on item by item. For a tracked item, OpenKedai:

- takes stock off when the item is sold and paid for, and puts it back when it's refunded back on
  the shelf;
- adds what you receive, and changes stock when you adjust or count it;
- shows what's on hand, warns when an item is low or out, and keeps a history of every change
  with who made it, on which till, when and why;
- values your stock at its cost, if you give one.

It never stops a sale. If the till says there are none left but a customer brings one to the
counter, you can still sell it: stock goes below zero (shown plainly, like `−2`) until you receive
or count again. A notice on the till says when a tracked item at or below zero is added; you can
switch it off in **Shop settings → Stock**.

It doesn't order from suppliers, move stock between outlets, or know about recipes (one coffee
using 18 g of beans). Those may come later.

## Switching tracking on

In the back office, open the item on **Menu** and tick **Track stock** (on a till: **Settings →
Menu**, the item, **Track stock**). The form asks **How many
do you have now?**: that count is where the item starts. You can also give it:

- a **low stock level**: the item shows as low when its stock is at or below it, so you know to
  reorder;
- a **cost**: what one piece (or one kilogram, litre or metre) costs you.

Stock is kept in the item's own unit: pieces for most goods, and kilograms, litres or metres for
items [sold by weight or length](retail.md#items-sold-by-weight-or-length), to the gram,
millilitre or millimetre. So the stock page shows `24` for tins and `12.345 kg` for prawns.
Behind the scenes every sale is counted anyway, so switching tracking on later loses nothing.

To start many items at once, put their stock in the product import's `stock` column (see
[Importing and exporting](#importing-and-exporting)).

## The Stock page

**Stock** in the back office lists every tracked item with what's on hand, its low level, its cost
and the value of what's on the shelf. Show **All**, only **Low** items (at or below their level,
out of stock included) or only those **Below zero**, and search by name, SKU or barcode. The tiles
at the top count the items tracked, those low or out and those below zero, and add up the stock
value. Tap an item to see its history and to receive, adjust or count just that item.

![The back office's Stock page: tiles counting 26 items tracked, 4 low or out, 1 below zero and the stock value, then each item's on hand, low level, cost and value, Gula Pasir 1kg marked Low](images/en/office-stock.jpg)

![Milo Tin 1kg's history in the back office: on hand, low level, cost and value, Receive, Adjust and Count, then the movements newest first: used in the shop, received from the supplier with its reference, counted from the import](images/en/office-stock-history.jpg)

## Receiving goods

When a delivery comes, press **Receive**, scan or type each item and how many came. You can add
what each one cost (which becomes the item's cost), the supplier, their invoice or delivery order
number, and a note. Everything shows in each item's history.

## Adjusting

Press **Adjust** when stock changes for a reason other than a sale: **damaged**, **expired**,
**lost**, **stolen**, **found**, **used in the shop**, a **correction**, or **other** (with a note
saying why). Choose whether it takes stock off or adds it, and how much.

## Counting and stock takes

A count sets an item's stock to what you found on the shelf. Items you don't count are left as
they are, so you can count one shelf today and another next week.

- **Count** on the Stock page: type what you counted next to each item. The page shows what was
  expected and the difference as you type.
- **Stock take from a file**: count into a spreadsheet and upload it as CSV, with a `counted`
  column and a column naming each item, `id`, `sku` or `barcode` (looked up in that order, as the
  product import does). A `name` column may be there to help you; it's ignored. The easiest start
  is **Export levels** on the Stock page, which has every tracked item. The preview shows each
  item's expected count, what you counted and the difference, lists any mistakes first, and saves
  nothing until the file has none. Add a note (who counted, or why) and it's kept with each count.

```csv
sku,name,counted
MILO-1KG,Milo Tin 1kg,24
BK-200,Biskut Kelapa 200g,0
GULA,Gula Kasar,12.500
```

Each count shows in the item's history as counted, with what was expected, who saved it and the
note.

![A stock take from a file before saving: what differs, what is as expected, and each item's expected count, counted and difference](images/en/office-stock-take.jpg)

### Counting while the shop is open

You don't have to close to count. What's expected is read at the moment a count is saved, so a
sale made while you're counting is only taken off once.

**The one catch is a till that's offline.** A sale made on a till that hasn't synced yet isn't in
what was expected, so when it arrives it's taken off again. Before you save a stock take from a
file, the preview lists the tills that haven't been seen in the last hour. Let every till sync
before you count, or count those items again afterwards.

## Refunds

When you refund an item that tracks stock, the till asks whether it goes **back on the shelf**
(the default) or is **written off** (damaged, opened, thrown away). Back on the shelf adds it to
stock again; written off leaves stock as it is and shows in the history as written off. Refunds
made before stock existed count as back on the shelf.

## Variants

An item can have **variants**, such as a T-shirt in S, M and L, or a phone case in red and blue.
Each variant is an item of its own, with its own price, SKU, barcodes, stock and cost, grouped
under the parent item. At the till the parent's tile opens a choice of its variants; scanning or
searching finds a variant directly. The parent itself isn't sold and has no stock of its own.

In the back office, open the item on **Menu** and press **Make variants**. Type a label for each
(`S`, `M`, `L`, or `Red / L`) and, only where it differs, a price or SKU. Each variant is named
after the item (`T-shirt S`) and takes its category, tax code and settings. The item's form then
lists its variants in the order the till shows them, with buttons to move them up and down.

An item you already have can become a variant too: open it and choose its parent under **Variant
of**, with its label. One level only: a variant can't have variants of its own. The menu list
shows variants under their parent, and the parent says how many it has.

![Selipar Jepun's form in the back office: its four sizes, Saiz 7 to Saiz 10, in the order the till shows them with buttons to move them, and Make variants](images/en/office-product-variants.jpg)

## Cost and stock value

The cost of an item is set on its form, when receiving goods, or in the product import's `cost`
column; the latest one counts. The Stock page values each item at **on hand × latest cost**, adds
them up, and says how many tracked items have no cost yet. Stock below zero counts as nothing in
the value.

Costs stay on the hub, in the back office: cashiers' tills never receive them, and plugins can't
read them. Owners and managers both see costs and the stock value.

## At the till

Everything about stock shows on a till only when it can be used there: on a till of its own, or on
a till whose hub has been updated to know stock. A shop that tracks nothing sees the till exactly as
before.

**Where cashiers see stock.** A tracked item's tile on the register shows **Low** or **Out** when it
is; search results say how many are in stock; **Check price** shows **In stock: 12** (or
`0.346 kg`) on the item's card; the choice of a T-shirt's variants shows each variant's stock.

**The out-of-stock notice.** When an item is added beyond what's on hand (the last one on the shelf
sells quietly, the next one doesn't), an amber notice under the search says so. The item is added
all the same: selling is never stopped. **Shop settings → Stock** (on a till: **Settings → Shop →
Stock**) can switch the notice off.

**The Stock screen.** Staff allowed to manage stock (see [Who may manage stock](#who-may-manage-stock))
find **Stock** in the staff menu: the tracked items with what's on hand, **All**, **Low** or **Below
zero**, and a search. Tapping an item shows its stock, its low level and its history, with
**Count**, **Adjust** and **Receive** for it. On a tablet the list and the item sit side by side; on a
phone the item opens over the list.

![The till's Stock screen on a tablet: the tracked items with what's on hand, and Milo Tin 1kg beside them with 17 on hand and its history: used in the shop, received, counted](images/en/pos-stock.jpg)

- **Receive** takes items scanned (a keyboard scanner) or searched, a quantity each in the item's
  unit, the supplier, their invoice or delivery order number and a note. Tills never see costs, so a
  cost is given in the back office.
- **Adjust** takes items, **Take off** or **Add** and an amount each, a reason, and a note (needed
  for **Other**).
- **Count** sets one item's stock to what you counted.

**A stock take on the till.** **Stock → Stock take** opens a count that stays on this till until you
finish it, so you can leave it, sell, and come back (**Continue the stock take**). Scan each item on
the shelf: each scan counts one more. A weight label adds its weight; an item sold by weight, or a
price label, asks you to type the count. You can also search and tap an item, or tap a counted line
to type its count. Each line shows **Counted**, **Expected** and the **Difference**. **Finish and save**
writes the counts with your note; items you didn't count keep their stock; **Discard** throws the
take away. A sale made while the take goes on is counted once: each count remembers what was
expected when you counted it. If this till hasn't synced with the hub in the last ten minutes, the
take says so, because sales on tills that haven't synced may be counted twice.

![A stock take on a phone: three items counted by scanning, each with Counted, Expected and the Difference in green or red, a note, and Finish and save 3 counts](images/en/pos-stock-take.jpg)

**Refunds.** For each refunded item that tracks stock, the refund screen asks **Back on the shelf**
(the default) or **Write off**.

**Variants.** A parent item is one tile on the register that opens **Choose T-shirt**; a scan of a
variant's own barcode adds it straight away, and a search finds the variants by name.

![The register after tapping Selipar Jepun: Choose Selipar Jepun lists its four sizes with each one's price and how many are on hand, Saiz 9 marked Low](images/en/pos-variants.jpg)

**On the item's form** (**Settings → Menu**): **Track stock**, **How many do you have now?** when you
switch it on, **Low stock level**, and **Variant of** with its **Variant label**, to make an item a
variant of another on a till without a back office.

**Settings → Hub** says how far the till's stock is: on the first start after an update the till
reads every sale it has to count stock, in the background, while you keep selling; the line says
**Counting stock…** until it's done, then when stock was last brought up to date.

## What needs a hub

Stock itself doesn't need a hub: a single till keeps its own stock, receives, adjusts, takes stock,
makes variants on its item form, and shows its low-stock list on its own. These need the back office, so a hub (a hub on a laptop or in the cloud
is enough, see [Running a hub](hub.md)):

- costs and the stock value;
- the Stock page, stock takes from a file and the exports;
- variants made with **Make variants**, and the product import's stock columns.

## Who may manage stock

**Shop settings → Stock → Who may receive, adjust and count stock** (on a till: **Settings → Shop →
Stock**) decides who can change stock:
managers and owners (the default), owners only, or everyone, cashiers too. It applies on the tills
and in the back office. Only an owner can change it. Anyone can still sell, whatever it says.

## Importing and exporting

The product import (see [Selling goods](retail.md#the-csv-file)) has columns for stock:

| Column | What goes in it |
| --- | --- |
| `track_stock` | `yes` or `no`. |
| `low_stock` | The low stock level in the item's unit, like `5` or `0.500`; `none` clears it. |
| `stock` | What's on hand now, in the item's unit. The item must track stock. Opening stock for new items, or a recount: it's saved as a count (shown as from the product import), so only staff who may [manage stock](#who-may-manage-stock) can import a file with it. |
| `cost` | The cost, like `4.50`. |
| `parent` | The `id` or `sku` of the item this one is a variant of, in the shop or in the same file; `none` makes it an item of its own again. |
| `variant_label` | How the variant is named in the choice at the till, like `Red / L`; `none` clears it. |

The export writes what's on hand in the `stock` column, so importing the same file again counts
nothing new. Files from other systems bring their stock and cost columns too (see
[Importing products from another system](importing.md)): their stock switches tracking on. Their
variants become items of their own, named "Item (Option)"; to group them under one item, open each
on **Menu** and choose **Variant of**.

The Stock page exports **levels** (each item's stock, low level, state, cost and value) and
**movements** between two days (every change with who, when and why) as CSV files for a
spreadsheet.

## Several outlets

Stock is kept per outlet, so when a shop with several outlets shares one catalog later, each
outlet keeps its own counts.
