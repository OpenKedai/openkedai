import { enPosScanner } from "./en-pos-scanner";
import { enWeighed } from "./en-weighed";
/**
 * English messages for the retail register (ADR 0038): the kind of register, codes on products,
 * search and scanning, prices entered at the till. Part of the `en` catalog, kept apart so each
 * file stays short.
 */
export const enRetail = {
  ...enPosScanner,
  ...enWeighed,
  "register.mode.title": "Kind of register",
  "register.mode.intro":
    "A shop's register finds items by barcode, SKU or name, and has no tables. New items there skip the kitchen and service charge.",
  "register.mode.restaurant": "Restaurant or café",
  "register.mode.retail": "Shop",
  "register.mode.outlet": "Same as the shop",
  "register.mode.device": "This device",
  "register.mode.deviceHint": "For a café counter and a shop till in one place.",

  "settings.openPriceRole": "Who may enter prices at the till",
  "settings.openPriceRole.cashier": "Cashiers and up",
  "settings.openPriceRole.manager": "Managers and up",
  "settings.openPriceRole.owner": "Owners only",

  "setup.kind": "What do you sell?",
  "setup.kind.restaurant": "Food and drinks",
  "setup.kind.retail": "Goods in a shop",
  "setup.sampleGoods": "Start with a few sample goods",

  "product.sku": "SKU",
  "product.barcodes": "Barcodes",
  "product.addBarcode": "Add",
  "product.barcodePlaceholder": "Type or scan a code",
  "product.removeBarcode": "Remove barcode {code}",
  "product.openPrice": "Price at sale",
  "product.openPriceHint": "The till asks for the price each time it's sold.",
  "product.suggestedPrice": "Suggested price (RM)",
  "product.barcode.invalid.empty": "Enter a code.",
  "product.barcode.invalid.tooLong": "A code has at most 48 characters.",
  "product.barcode.invalid.characters": "A code uses only English letters, digits and symbols.",
  "product.barcode.invalid.checkDigit": "The last digit of {code} doesn't match. Check the number.",
  "product.barcode.taken": "Barcode {code} already belongs to {product}.",
  "product.sku.taken": "SKU {code} already belongs to {product}.",
  "product.skuShort": "SKU {sku}",

  "menu.codeConflicts": "Barcodes taken on another device",
  "menu.codeConflict": "Barcode {code} went to {product} on another device.",
  "menu.codeConflictsHint":
    "Another device gave these codes to other items first. Check the items, and give them new codes if needed.",
  "menu.codeConflictsClear": "Got it",

  "hub.catalogApply": "Menu: {count} items, last update took {seconds} s",

  "register.search": "Search",
  "register.searchOrScan": "Search or scan",
  "register.searchClear": "Clear search",
  "register.noResults": "Nothing matches “{query}”.",
  "register.scan": "Scan",
  "register.scanStop": "Stop scanning",
  "register.scanHint": "Point the camera at a barcode.",
  "register.unknownCode": "No item has barcode {code}.",
  "register.invalidCode": "{code} isn't a barcode or SKU of an item.",
  "register.addWithCode": "Add item",
  "register.customAmount": "Custom amount",
  "register.customAmountName": "Description (optional)",
  "register.enterPrice": "Enter the price",
  "register.addPrice": "Add {amount}",
  "register.priceRequired": "Enter a price above zero, like 3.50.",
  "register.priceTooHigh": "A price at the till can be at most {amount}.",
  "register.priceNotAllowed": "You can't enter prices at the till. Ask a manager or the owner.",
  "register.cameraDenied": "Allow the camera in this device's settings to scan barcodes.",

  "print.customAmount": "Custom amount",
} as const;
