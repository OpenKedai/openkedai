/**
 * English messages for the till's features of ADR 0042 and the plan of 2026-12-02: receipt codes
 * and the receipt search, labels and shop-made barcodes, quantity entry and the price check. POS
 * and printed keys (`label.*` must fit a 32-column line). Part of the `en` catalog.
 */
export const enTill = {
  "product.barcode.invalid.reserved": "{code} is a receipt's code, not an item's.",
  "product.barcode.generate": "Generate",
  "product.barcode.noSegment": "This device can't make barcodes. Make them in the back office.",
  "office.barcode.reason.reserved": "This is a receipt's code, not an item's.",

  "receiptScan.missing": "Receipt {number} of {date} isn't on this till.",
  "receiptScan.elsewhere":
    "It was paid at till {device}. Once both tills have synced, scan it again.",
  "receiptScan.notThisShop":
    "It isn't a sale of this shop, or it was paid on a till that was set up again.",
  "receiptScan.syncNow": "Sync now",

  "orders.searchReceipt": "Receipt number",
  "orders.searchHint": "Type the number, like 0042 or T2-0042, or scan the receipt.",
  "orders.searchNone": "No receipt {query} in the last {days} days.",
  "orders.scanReceipt": "Scan receipt",

  "printers.barcode": "Barcodes",
  "printers.barcode.image": "As an image (any printer)",
  "printers.barcode.native": "Printer's own (sharper, not on every printer)",
  "printers.receiptBarcode": "Barcode on receipts",
  "printers.receiptBarcodeHint": "Scan it later to find the sale for a refund or a reprint.",

  "register.qty": "Qty",
  "register.qtyNext": "Next item × {quantity}",
  "register.qtyClear": "Cancel quantity",
  "register.qtyTooMany": "Up to 999 at a time.",
  "register.qtyWhole": "Enter a whole number.",
  "register.qtySet": "Set",
  "register.qtyWeighed":
    "{name} is sold by weight, so a typed quantity can't be used. Scan or tap it again without one.",

  "priceCheck.button": "Check price",
  "priceCheck.on": "Price check: scans and taps show the price and add nothing.",
  "priceCheck.done": "Done",
  "priceCheck.inclTax": "Includes {code} {rate}",
  "priceCheck.plusTax": "{price} before {code} {rate}",
  "priceCheck.noTax": "No tax",
  "priceCheck.add": "Add to order",
  "priceCheck.add.quantity": "Add {quantity}",

  "labels.title": "Print labels",
  "labels.item": "One item",
  "labels.category": "A category",
  "labels.changed": "Changed since the last print",
  "labels.changedSince": "{count} items changed since {time}",
  "labels.neverPrinted": "No labels printed on this device yet: all {count} items.",
  "labels.copies": "Copies",
  "labels.printer": "Printer",
  "labels.noPrinter": "Add a receipt printer in Settings → Printers first.",
  "labels.noCode": "{count} without a barcode print without bars.",
  "labels.generate": "Give them barcodes",
  "labels.print": "Print {count} labels",
  "labels.job": "Labels ({count})",
  "labels.queued": "Sent to the printer.",

  "register.qtyTitle": "Quantity of the next item",
  "register.qtyDelete": "Delete",
  "priceCheck.sku": "SKU {sku}",
  "priceCheck.barcodes": "Barcode {codes}",
  "priceCheck.label": "This label: {value}",
  "priceCheck.stock": "In stock: {quantity}",
  "labels.printLabel": "Print label",
  "labels.pickItem": "Search for an item or scan its barcode.",
  "labels.nothing": "No items to print.",
  "labels.generated": "{count} items got a barcode.",
  "labels.printerSettings": "Printers",
  "settings.display.expires": "The code works until {time}.",
  "settings.display.newCode": "New code",
  "settings.display.connected": "Following this till",

  "settings.display.learnMore": "Read about customer displays",

  "label.taxIncluded": "Incl. SST",
  "label.perUnit": "{price} / {unit}",
} as const;

/** The hub's error answers for these features. */
export const enTillServer = {
  "server.menu.barcodeReserved": "A receipt's code can't be an item's barcode.",
} as const;

export type TillKey = keyof typeof enTill;
export type TillServerKey = keyof typeof enTillServer;
