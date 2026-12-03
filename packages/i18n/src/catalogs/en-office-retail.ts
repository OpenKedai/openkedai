import { enOfficeImport } from "./en-office-import";
import { enOfficeStockErrors } from "./en-office-stock-errors";
/**
 * English back office messages for selling goods (ADR 0038): product codes, the product import
 * and export, and the kind of register. Spread into `enOffice`, so they are office keys too.
 */
export const enOfficeRetail = {
  "office.menu.sku": "SKU",
  "office.menu.skuHint": "Your own code for the item, up to 40 characters.",
  "office.menu.barcodes": "Barcodes",
  "office.menu.barcodesHint": "Type or scan a barcode and press Enter. An item can have several.",
  "office.menu.addBarcode": "Add",
  "office.menu.removeBarcode": "Remove barcode {code}",
  "office.menu.barcodeAdded": "{code} is already on this item.",
  "office.menu.openPrice": "Price at sale",
  "office.menu.openPriceHint": "The till asks for the price each time this item is sold.",
  "office.menu.suggestedPrice": "Suggested price",
  "office.menu.suggestedPriceHint": "Optional.",
  "office.menu.searchPlaceholder": "Name, SKU or barcode",
  "office.menu.showingFirst":
    "Showing the first {shown} of {total} items. Search to find the others.",
  "office.menu.duplicateSku": "Same SKU as another item",
  "office.menu.duplicateSkus":
    "Some items share a SKU: {skus}. Give each item its own, so imports and the till find the right one.",
  "office.barcode.invalid": "{code} isn't a valid barcode. {reason}",
  "office.barcode.reason.empty": "It's empty.",
  "office.barcode.reason.tooLong": "It's longer than 48 characters.",
  "office.barcode.reason.characters": "It has characters a barcode can't have.",
  "office.barcode.reason.checkDigit":
    "The last digit (the check digit) doesn't match: check the number.",

  "office.import.button": "Import",
  "office.export.products": "Export",
  "office.import.title": "Import items",
  "office.import.intro":
    "Add or update many items at once from a file: a CSV or Excel file of your own, this back office's export, or the product export of another point of sale or online shop. Nothing is saved until you've checked the preview.",
  "office.import.columns":
    "Columns: {columns}. Only name is needed. A row whose id or SKU matches an item updates it; any other row adds an item. Empty cells keep what the item has.",
  "office.import.exportFirst": "To start from your menu, export it, change it and import it again.",
  "office.import.choose": "Choose a file",
  "office.import.another": "Choose another file",
  "office.import.checking": "Checking {file}…",
  "office.import.file": "File: {file}",
  "office.import.counts.create": "{count} new",
  "office.import.counts.update": "{count} to update",
  "office.import.counts.unchanged": "{count} unchanged",
  "office.import.counts.error": "{count} with errors",
  "office.import.newCategories": "New categories ({count}): {names}",
  "office.import.fileProblem": "This file can't be imported.",
  "office.import.line": "Line",
  "office.import.action": "Action",
  "office.import.action.create": "New",
  "office.import.action.update": "Update",
  "office.import.action.unchanged": "Unchanged",
  "office.import.action.error": "Error",
  "office.import.problems": "Problems",
  "office.import.onlyErrors": "Only rows with errors",
  "office.import.showing": "Rows {from}–{to} of {total}",
  "office.import.previous": "Previous",
  "office.import.next": "Next",
  "office.import.fixFirst":
    "Fix the rows with errors in your file, save it as CSV, and choose it again.",
  "office.import.nothing": "Every row matches the menu already: there's nothing to import.",
  "office.import.commit": "Import {count} items",
  "office.import.commitOne": "Import 1 item",
  "office.import.importing": "Importing…",
  "office.import.done": "Imported: {created} new, {updated} updated, {unchanged} unchanged.",
  "office.import.doneCategories": "New categories: {count}.",
  "office.import.recheck": "Check the file again",
  "office.import.backToMenu": "Back to the menu",
  "office.import.error.encoding":
    "This file's text can't be read in the encoding chosen. Choose another encoding above, or in Excel save it as \"CSV UTF-8 (Comma delimited)\"; in Google Sheets, download it as CSV.",
  "office.import.error.header": "The file has no rows. Its first row names the columns.",
  "office.import.error.quote": "A quote mark opened on line {line} is never closed.",
  "office.import.error.column":
    "The column \"{column}\" isn't one the import knows, or it's missing (name is needed).",
  "office.import.error.tooMany":
    "Too many items: up to {max} rows in a file, and up to {max} items in the shop, deleted ones included.",
  "office.import.error.columnTwice": 'The column "{column}" is in the file more than once.',
  "office.import.error.tooManyBarcodes":
    "Too many barcodes: up to {max} in the shop, removed ones included.",
  "office.import.error.barcodeCount": "Up to {max} barcodes per item.",
  "office.import.error.id": "No item has the id {id}.",
  "office.import.error.name": "Give a name of up to {max} characters.",
  "office.import.error.price":
    "The price \"{value}\" isn't valid: write it like 12.90. A new item needs a price unless it's priced at sale.",
  "office.import.error.taxCode": "\"{code}\" isn't one of the shop's tax codes.",
  "office.import.error.category": "A category name is up to {max} characters.",
  "office.import.error.sku": "A SKU is up to {max} characters.",
  "office.import.error.skuAmbiguous":
    "{count} items have the SKU {sku}: give each its own first, or use the id column.",
  "office.import.error.skuTaken": "The SKU {sku} already belongs to {product}.",
  "office.import.error.skuRepeated": "The SKU {sku} is also on line {line}.",
  "office.import.error.barcode": "{code} isn't a valid barcode. {reason}",
  "office.import.error.excel":
    '"{code}": Excel turned this barcode into a rounded number. Format the column as Text, then type or paste the codes again.',
  "office.import.error.barcodeTaken": "Barcode {code} already belongs to {product}.",
  "office.import.error.barcodeRepeated": "Barcode {code} is also on line {line}.",
  "office.import.error.boolean": '"{value}" isn\'t yes or no.',
  "office.import.error.duplicateRow": "Line {line} is about the same item.",
  "office.import.error.unit": '"{value}" isn\'t a unit: leave it empty, or write each, kg, l or m.',
  "office.import.error.tare": "\"{value}\" isn't a tare: write it in the item's unit, like 0.015.",
  "office.import.error.scaleCode": '"{value}" isn\'t a scale code: a number from 1 to {max}.',
  "office.import.error.scaleCodeTaken": "Scale code {code} already belongs to {product}.",
  "office.import.error.measuredOpenPrice":
    "An item sold by weight or length can't be priced at the sale.",
  "office.import.error.stockUntracked":
    "Stock is given but the item doesn't track stock: write yes in track_stock.",
  "office.import.error.parent":
    "\"{value}\" can't be this item's parent: give the id or SKU of an item that isn't a variant, and not one with variants of its own.",
  "office.import.error.variantLabel": "A variant label is up to {max} characters.",
  "office.import.error.lowStock":
    "\"{value}\" isn't a low-stock level: a number of zero or more in the item's unit, or none.",
  "office.import.error.stock":
    "\"{value}\" isn't stock on hand: a number of zero or more in the item's unit, like 12 or 0.500.",
  "office.import.error.cost": '"{value}" isn\'t a cost: write an amount like 4.50.',
  ...enOfficeStockErrors,

  "office.settings.register": "Register",
  "office.settings.registerMode": "Kind of register",
  "office.settings.registerMode.restaurant": "Restaurant or café",
  "office.settings.registerMode.retail": "Shop",
  "office.settings.registerModeHint":
    "A shop's register finds items by barcode or search, with no tables or order types, and new items start without service charge or kitchen tickets. Each device can choose differently in its own Settings.",
  "office.settings.openPriceRole": "Who may enter prices at the till",
  "office.settings.openPriceRole.cashier": "Cashiers and up",
  "office.settings.openPriceRole.manager": "Managers and up",
  "office.settings.openPriceRole.owner": "Owners only",
  "office.settings.openPriceRoleHint": "For items priced at sale and custom amounts.",
  ...enOfficeImport,
} as const;

export type OfficeRetailKey = keyof typeof enOfficeRetail;
