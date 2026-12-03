# Importing products from another system

Moving to OpenKedai from another point of sale or an online shop? Export your products from
it and choose that file in the back office under **Menu → Import**. The hub reads CSV files,
tab-separated text and Excel workbooks (`.xlsx`, the first sheet), recognises the export files of
several systems from their column names, and lets you say what each column of any other file
holds. Nothing is saved until you've checked the preview, and then every row is saved or none.

The other systems' names below only say what a file is: OpenKedai isn't connected to,
endorsed by or a partner of any of them.

## Systems the import recognises

When the file's columns match one of these, **Where is this file from?** shows it and the
columns are mapped for you. You can still choose another system or **Another file** by hand.

| System | Which file | How to get it |
| --- | --- | --- |
| StoreHub | The products CSV of StoreHub BackOffice | StoreHub's help describes exporting products to CSV from **Products** in BackOffice, and the same columns as its import template. |
| Loyverse | The items export | Export the item list from **Items** in the Loyverse Back Office. |
| Square | The item library spreadsheet (Excel or CSV) | Export the item library from **Items** in the Square Dashboard. |
| Shopify | The products CSV (current and older column names) | In Shopify admin, **Products → Export**. |
| Lightspeed Retail (X-Series, formerly Vend) | The products CSV | Export your products as CSV from the product list. |
| Lightspeed Retail (R-Series) | An item list export | Export the item list from **Inventory**. |
| Zettle | The product library file | In the Zettle back office, **Products → Import or export**. |
| EasyStore | The products CSV | In EasyStore admin, **Products**, the ⋮ menu, export products. |
| iREAP POS | The product master data file | The `;`-separated file in iREAP's own template. |
| WooCommerce | The product CSV export | In WordPress, **Products → Export**. |
| Odoo | The product import template, or an export with the same fields | **Products → Import** offers the template; an export of Name, Internal Reference, Barcode, Sales Price, Cost and Product Category reads the same. |

StoreHub, Zettle and EasyStore are built from the vendor's published description of the file and
haven't been tried with a real export yet: the page says so under the choice. Check the preview
before importing.

## What happens to each part of the file

- **Variants.** OpenKedai doesn't have variants yet. Each variant becomes an item of its own,
  named like `Latte (Large)`, with its own SKU, price and barcodes. Rows of one product (sharing a
  handle, a parent SKU or a name) take the name, category and tax of the product's first row.
  WooCommerce variations keep their own names, like `Hoodie - Red`.
- **Rows that aren't items.** Rows that only add pictures to the product above (Shopify), parts of
  a composite product (Lightspeed), a product's own row above its variants (StoreHub,
  WooCommerce), and items marked archived or not for sale are left out. The preview counts them.
- **Prices.** `RM 12.90`, `MYR12.90` and `$12.90` read as 12.90. Where cells are separated by `;`
  or tabs, `12,90` reads as 12.90. A price written `Variable` (Square), a price type of
  `Variable` (StoreHub) or an empty price (Loyverse, Zettle) makes the item priced at sale.
- **Categories.** A category with levels, like `Drinks > Hot` or `All / Drinks`, takes its last
  level. When a cell lists several categories, the first is taken.
- **Tax.** Other systems' tax settings rarely match Malaysian tax codes, so a new item takes the
  shop's default tax code unless the file names one of the shop's tax codes (such as `SR6`) or a
  rate only one code has (6% or 8%). A rate of 0% could mean zero-rated, exempt or not taxable,
  so it keeps the default. Each item where this happened says so in the preview. Check tax codes
  after importing.
- **Sold by weight.** Loyverse's **Sold by weight** column is read: `Y` makes the item sold per
  kilogram (Loyverse's file doesn't name the unit), `N` by the piece. Other systems' unit columns
  (StoreHub's **Unit**, Square's **Unit and Precision**, iREAP's **UnitOfMeasure**, Zettle's
  **Custom unit**) are listed as not imported, since their files don't say how the unit is
  written; set **Sold by** on those items after importing. Shipping weights (Shopify, EasyStore,
  Odoo) are never read as how an item is sold.
- **Modifiers.** Modifier columns aren't imported: set the groups up in **Menu → Modifiers** and
  add them to items.
- **Stock and cost.** A stock column becomes the item's opening stock (a stock take shown as
  from the import) and switches stock tracking on for that item; a cost column becomes the item's
  cost, kept on the hub (see [Stock](stock.md)). The stock column follows
  [who may manage stock](stock.md#who-may-manage-stock): when the shop keeps stock to owners, a
  manager's file with stock in it can't be imported, and the preview says so before **Import**
  (ask an owner, or take the stock column out).
- **Variants.** Each variant becomes an item of its own, named "Item (Option)", with its own SKU,
  barcodes and stock. To group them under one item at the till, open each on **Menu** and choose
  **Variant of**, or export, fill in the `parent` and `variant_label` columns and import again
  (see [Variants](stock.md#variants)).
- **Pictures, suppliers.** There's nowhere to keep them yet. The preview lists every column it
  didn't import.

## Any other file

For a file the import doesn't recognise, it guesses each column from its header, in English,
Malay or Chinese: `Name`, `Nama Produk` or `商品名称` is the name, `Harga (RM)` or `售价` the
price, `Kod Bar` or `条码` the barcodes, `Unit`, `Unit jualan` or `单位` how the item is sold,
`Tara` or `皮重` the tare, `Kod penimbang` or `秤码` the scale code, and so on. A unit cell may
say `kg`, `Kilogram`, `liter`, `meter`, `公斤`, or `pcs`, `biji` or `个` for by the piece; any other
unit (grams, pounds, boxes) leaves the item as it is and the row says so. A yes/no **Sold by
weight** column (`按重量出售`, `Ditimbang`) makes items sold per kilogram. The **Columns** table shows each column with
its first cells: change **Import as** where the guess is wrong, or choose **Don't import**, and
the preview is checked again. Only the name is needed. A row with a SKU finds the item that has
it, as in [the import's own format](retail.md#importing-products-from-a-spreadsheet), so importing
the same file twice updates those items rather than adding them again.

![Importing a file from another system: Where is this file from? says Another file, and the Columns table lists Nama Barang as Name, Kumpulan as Category, Harga Jual (RM) as Price and Kod Bar as Barcodes, each with its first rows](images/en/office-import-mapping.jpg)

**Text encoding.** Most files are UTF-8 and are read as such. UTF-16 (Excel's **Unicode
Text**), and older files in GBK (Simplified Chinese Windows) or Windows-1252 are recognised too.
A file in Big5 (Traditional Chinese) or one whose letters look wrong in the preview: choose its
encoding under **Text encoding**.

**Excel.** The first sheet of an `.xlsx` workbook is read, with long barcodes as they were typed
and the values formulas last calculated (formulas are never run). Old `.xls` files can't be read:
save them as `.xlsx` or CSV UTF-8. A file can be up to 2 MB and 10,000 rows.
