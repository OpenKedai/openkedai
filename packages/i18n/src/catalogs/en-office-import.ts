/**
 * English back office messages for importing other systems' files (ADR 0038, product import):
 * where the file is from, its columns, and what the preview says about reading it. Spread into
 * `enOfficeRetail`, so they are office keys too.
 */
export const enOfficeImport = {
  "office.import.source": "Where is this file from?",
  "office.import.source.openkedai": "OpenKedai (this back office's export)",
  "office.import.source.other": "Another file",
  "office.import.source.detected": "Recognised from its columns as {name}.",
  "office.import.source.notDetected":
    "Not recognised as a known system's file: check what each column is.",
  "office.import.source.docs":
    "Based on {name}'s published format, not yet tried with a real export: check the preview.",
  "office.import.encoding": "Text encoding",
  "office.import.encoding.utf-8": "UTF-8",
  "office.import.encoding.utf-16le": "UTF-16 (Excel's Unicode text)",
  "office.import.encoding.utf-16be": "UTF-16 big-endian",
  "office.import.encoding.gb18030": "Chinese, Simplified (GBK)",
  "office.import.encoding.big5": "Chinese, Traditional (Big5)",
  "office.import.encoding.windows-1252": "Western (Windows-1252)",
  "office.import.excelFile": "Excel file: the first sheet is read.",
  "office.import.mapping": "Columns",
  "office.import.mappingHint":
    "What each column of the file holds. Change one and the preview below is checked again.",
  "office.import.showMapping": "Show the columns",
  "office.import.hideMapping": "Hide the columns",
  "office.import.columnName": "Column in the file",
  "office.import.example": "First rows",
  "office.import.importAs": "Import as",
  "office.import.field.none": "Don't import",
  "office.import.field.id": "OpenKedai id",
  "office.import.field.name": "Name",
  "office.import.field.variant": "Option (variant)",
  "office.import.field.group": "Rows of one product (handle)",
  "office.import.field.category": "Category",
  "office.import.field.price": "Price",
  "office.import.field.open_price": "Price at sale (yes or no)",
  "office.import.field.tax_code": "Tax code",
  "office.import.field.tax_rate": "Tax rate (%)",
  "office.import.field.tax_flag": "This tax applies (yes or no)",
  "office.import.field.sku": "SKU",
  "office.import.field.barcodes": "Barcodes",
  "office.import.field.service_charge": "Service charge (yes or no)",
  "office.import.field.send_to_kitchen": "Send to kitchen (yes or no)",
  "office.import.field.unit": "Sold by (kg, l, m or each)",
  "office.import.field.sold_by_weight": "Sold by weight (yes: per kg)",
  "office.import.field.tare": "Tare (in the item's unit)",
  "office.import.field.scale_code": "Scale code",
  "office.import.field.active": "For sale (yes or no)",
  "office.import.field.archived": "Archived (yes or no)",
  "office.import.field.cost": "Cost",
  "office.import.field.stock": "Stock on hand",
  "office.import.ignored": "Not imported: {columns}.",
  "office.import.later":
    "Stock and cost come from: {columns}. Stock becomes each item's count on hand and switches stock tracking on; a cost is kept on the hub only.",
  "office.import.stockOwnersOnly":
    "This file sets stock on hand, and in this shop only owners count stock (Shop settings). Ask an owner to import it, or take the stock column out of the file.",
  "office.import.notesTitle": "Reading this file",
  "office.import.note.parents":
    "Rows that only describe a product with variants are left out, and its variants imported: {count}.",
  "office.import.note.details":
    "Rows that only add pictures or details to the item above them are left out: {count}.",
  "office.import.note.inactive": "Items marked archived or not for sale are left out: {count}.",
  "office.import.note.variants":
    'Each variant becomes an item of its own, named "Item (Option)", with its own SKU, barcodes and stock. To group them under one item at the till, open each on Menu and choose Variant of. Variants in this file: {count}.',
  "office.import.note.paths":
    'Categories with levels take their last level: "Drinks > Hot" becomes "Hot".',
  "office.import.note.taxDefault":
    "Items whose tax isn't exactly one of the shop's tax codes take the shop's default, {code}: {count}.",
  "office.import.note.tax":
    "New items take the shop's default tax, {code}, unless the file names one of the shop's tax codes or a rate only one code has. Check tax codes after importing.",
  "office.import.note.modifiers":
    "Modifiers aren't imported: set them up in the menu's Modifiers tab, then add them to items.",
  "office.import.note.taxRow": 'Tax "{value}" kept as the shop\'s default, {code}.',
  "office.import.note.byWeight": "Items marked sold by weight are sold per kilogram: {count}.",
  "office.import.note.unitUnknown":
    "Units other than kg, l, m or by the piece are left as they are: {count}.",
  "office.import.note.unitRow": 'Unit "{value}" isn\'t kg, l or m: the item keeps how it is sold.',
  "office.import.note.sameName": "No option of its own: it has the same name as the row above.",
  "office.import.error.noName": "Choose the column that holds the items' names.",
  "office.import.error.mapping": "The file's columns changed. Choose the file again.",
  "office.import.error.xls":
    "This is an old Excel file (.xls). In Excel, save it as .xlsx or as CSV UTF-8, then choose it again.",
  "office.import.error.xlsx":
    "This Excel file can't be read. Save its first sheet as CSV UTF-8 and choose that.",
  "office.import.error.xlsxSize":
    "This Excel file is too big once unpacked. Save its first sheet as CSV and choose that.",
  "office.import.error.xlsxColumns": "The sheet has more than {max} columns.",
  "office.import.error.binary": "This isn't a CSV or Excel file.",
} as const;
