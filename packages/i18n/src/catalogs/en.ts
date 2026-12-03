import { enDisplay, enDisplayServer } from "./en-display";
import { enEInvoice } from "./en-einvoice";
import { enGuest, enGuestServer } from "./en-guest";
import { enKitchen } from "./en-kitchen";
import { enOffice } from "./en-office";
import { enPayments } from "./en-payments";
import { enPrint } from "./en-print";
import { enRetail } from "./en-retail";
import { enServer } from "./en-server";
import { enStaff } from "./en-staff";
import { enStock } from "./en-stock";
import { enTables } from "./en-tables";
import { enTheme } from "./en-theme";
import { enTill, enTillServer } from "./en-till";

/**
 * English messages for the POS app and its printouts: the source catalog.
 * Other languages (ms, zh-Hans) provide the same keys; `{name}` placeholders
 * are filled by `t()`.
 */
export const enPos = {
  "app.name": "OpenKedai",
  "app.sourceCode": "Source code",

  "setup.title": "Set up your shop",
  "setup.intro": "This takes a minute. You can change everything later in Settings.",
  "setup.outletName": "Shop name",
  "setup.ownerName": "Your name",
  "setup.pin": "Choose a 4–8 digit PIN",
  "setup.sstRegistered": "Registered for SST",
  "setup.sstNumber": "SST registration number",
  "setup.sampleMenu": "Start with a sample café menu",
  "setup.start": "Start selling",
  "setup.error.name": "Enter your shop name and your name.",
  "setup.error.pin": "A PIN is 4 to 8 digits.",
  "setup.error.sst": "Enter your SST registration number, or turn off SST.",

  "login.title": "Enter your PIN",
  "login.wrong": "That PIN doesn't match anyone. Try again.",
  "login.locked": "Too many wrong PINs. Try again in {seconds} seconds.",
  "login.enter": "OK",
  "login.delete": "Delete",
  "login.language": "Language",

  "register.newOrder": "New order",
  "register.held": "Open orders ({count})",
  "register.allItems": "All items",
  "register.emptyCart": "Tap an item to add it.",
  "register.noItems": "No items here yet.",
  "register.hold": "Hold",
  "register.charge": "Charge {amount}",
  "register.viewCart": "View order · {count} items · {amount}",
  "register.settings": "Settings",
  "register.shift": "Shift",
  "register.openShift": "Open shift",
  "register.sendToKitchen": "Send to kitchen ({count})",
  "register.printerProblem": "Printer problem",
  "register.logout": "Lock",
  "register.table": "Table {number}",
  "register.noTable": "No table",

  "channel.dine_in": "Dine-in",
  "channel.takeaway": "Takeaway",
  "channel.delivery": "Delivery",
  "channel.retail": "Retail",

  "item.add": "Add to order · {amount}",
  "item.update": "Update",
  "item.quantity": "Quantity",
  "item.note": "Note for the kitchen",
  "item.required": "Choose at least {count}",
  "item.upTo": "Choose up to {count}",
  "item.void": "Void item",
  "item.voidReason": "Why is this item voided?",
  "item.voided": "Voided",

  "cart.subtotal": "Subtotal",
  "cart.discount": "Discount",
  "cart.serviceCharge": "Service charge {rate}",
  "cart.tax": "SST {code} {rate}",
  "cart.total": "Total",
  "cart.billDiscount": "Bill discount",
  "cart.percentOff": "{rate} off",
  "cart.removeDiscount": "Remove discount",

  "orders.title": "Open orders",
  "orders.empty": "No open orders.",
  "orders.opened": "Opened {time} · {count} items",

  "payment.cash": "Cash",
  "payment.card": "Card",
  "payment.qr": "DuitNow QR",
  "payment.ewallet": "E-wallet",
  "payment.other": "Other",

  "checkout.title": "Payment",
  "checkout.due": "Amount due",
  "checkout.cashDue": "Cash due (rounded)",
  "checkout.rounding": "Rounding",
  "checkout.cash": "Cash",
  "checkout.card": "Card",
  "checkout.qr": "DuitNow QR",
  "checkout.tendered": "Cash received",
  "checkout.exact": "Exact",
  "checkout.payCash": "Take cash",
  "checkout.payCard": "Card payment received",
  "checkout.payQr": "QR payment received",
  "checkout.amount": "Amount",
  "checkout.reference": "Reference (optional)",
  "checkout.change": "Change",
  "checkout.noQr": "Add your DuitNow QR image in Settings to accept QR payments.",
  "checkout.qrHint": "Ask the customer to scan, then confirm once you see the payment.",
  "checkout.paid": "Paid",
  "checkout.remaining": "Remaining",
  "checkout.notEnough": "That is less than the cash due.",

  "shift.title": "Shift",
  "shift.none": "No shift is open on this device.",
  "shift.float": "Opening float (cash in the drawer now)",
  "shift.open": "Open shift",
  "shift.current": "Shift #{number}",
  "shift.openedBy": "Opened {time} by {name}",
  "shift.cashIn": "Cash in",
  "shift.cashOut": "Cash out",
  "shift.amount": "Amount",
  "shift.reason": "Reason",
  "shift.reasonHint": "e.g. Float top-up, paid ice supplier",
  "shift.record": "Record",
  "shift.printX": "Print X-report",
  "shift.close": "Close shift",
  "shift.count": "Count the cash in the drawer",
  "shift.counted": "Counted cash",
  "shift.expected": "Expected: {amount}",
  "shift.variance": "Over (+) / short (-): {amount}",
  "shift.blind": "The expected amount shows on the Z-report after closing.",
  "shift.openOrders": "Open orders: {count}. They count in the shift they are paid in.",
  "shift.closed": "Shift #{number} closed",
  "shift.printZ": "Print Z-report",
  "shift.reprint": "Print",
  "shift.printed": "Sent to the printer.",
  "shift.noPrinter": "No receipt printer is set up. Add one in Settings → Printers.",
  "shift.history": "Past shifts",
  "shift.historyRow": "#{number} · {opened} – {closed}",
  "shift.stillOpen": "open",
  "shift.view": "View",
  "shift.required": "Open a shift before taking payments.",
  "shift.done": "Done",

  "settings.title": "Settings",
  "settings.outlet": "Shop",
  "settings.menu": "Menu",
  "settings.staff": "Staff",
  "settings.printers": "Printers",
  "settings.language": "Language",
  "settings.language.intro":
    "The language of this device's screens. Receipts and kitchen tickets follow the shop's settings.",
  "settings.shifts": "Shifts",
  "settings.shiftsRequired": "Require an open shift to take payments on this device",
  "settings.shiftsRequiredHint":
    "Turn off on phones that only take orders. Payments taken without a shift are in no Z-report.",
  "settings.blindClose": "Blind close: hide the expected cash while counting",
  "settings.save": "Save",
  "settings.saved": "Saved",
  "settings.name": "Name",
  "settings.address": "Address",
  "settings.phone": "Phone",
  "settings.outletCode": "Outlet code (on receipts)",
  "settings.deviceCode": "Device code (on receipts)",
  "settings.sstNumber": "SST registration number (blank if not registered)",
  "settings.pricing": "Menu prices",
  "settings.pricing.exclusive": "Before SST",
  "settings.pricing.inclusive": "Include SST",
  "settings.serviceCharge": "Service charge (%)",
  "settings.serviceChargeBase": "Service charge on",
  "settings.serviceChargeBase.before_tax": "Price before SST",
  "settings.serviceChargeBase.after_tax": "Price after SST",
  "settings.serviceChargeChannels": "Service charge applies to",
  "settings.receiptHeader": "Receipt header",
  "settings.receiptFooter": "Receipt footer",
  "settings.receiptLanguage": "Receipt language",
  "settings.receiptSecondLanguage": "Second receipt language",
  "settings.kitchenLanguage": "Kitchen ticket language",
  "settings.language.none": "None",
  "settings.language.sameAsReceipt": "Same as receipts",
  "settings.duitNowQr": "DuitNow QR image",
  "settings.chooseImage": "Choose image",
  "settings.removeImage": "Remove",
  "settings.back": "Back",
  "settings.error.rate": "Enter a percentage from 0 to 100.",

  "menu.categories": "Categories",
  "menu.products": "Items",
  "menu.modifierGroups": "Options",
  "menu.addCategory": "Add category",
  "menu.addProduct": "Add item",
  "menu.addModifierGroup": "Add option group",
  "menu.price": "Price (RM)",
  "menu.category": "Category",
  "menu.taxCode": "SST code",
  "menu.serviceCharge": "Service charge applies",
  "menu.sendToKitchen": "Print in kitchen",
  "menu.modifierGroupsFor": "Option groups",
  "menu.minSelect": "Minimum",
  "menu.maxSelect": "Maximum",
  "menu.addModifier": "Add option",
  "menu.perLine": "Once per line",
  "menu.archive": "Remove",
  "menu.none": "None",
  "menu.sortOrder": "Position",
  "menu.error.price": "Enter a price like 12.90.",

  "staff.add": "Add staff",
  "staff.role.owner": "Owner",
  "staff.role.manager": "Manager",
  "staff.role.cashier": "Cashier",
  "staff.pin": "PIN",
  "staff.newPin": "New PIN (leave blank to keep)",
  "staff.pinInUse": "That PIN is already in use.",

  "setup.join": "Join an existing hub instead",

  "join.title": "Join a hub",
  "join.intro":
    "On a device that already uses the hub, an owner or manager opens Settings → Hub → Pair a device. Scan the QR code it shows, or type the hub address and code.",
  "join.scan": "Scan QR code",
  "join.scanned": "QR code scanned. Name this device and tap Join.",
  "join.cameraDenied": "Allow camera access to scan, or type the address and code.",
  "join.address": "Hub address",
  "join.addressHint": "For example 192.168.1.20",
  "join.code": "Pairing code",
  "join.deviceName": "Name for this device",
  "join.deviceNameHint": "For example Waiter phone",
  "join.submit": "Join",
  "join.newShop": "Set up a new shop instead",
  "join.nearby": "Hubs on this network",
  "join.nearbySearching": "Looking for hubs on this network…",
  "join.nearbyNone": "No hub found on this network. Type its address instead.",
  "join.nearbyAgain": "Look again",

  "hub.error.address": "That doesn't look like a hub address.",
  "hub.error.code": "That code is wrong or has expired. Ask for a new one.",
  "hub.error.setupCode": "That setup code is wrong. It's printed in the hub's log.",
  "hub.error.hasSales": "This device has sales of its own, so it can't join another shop.",
  "hub.error.unreachable":
    "Can't reach the hub. Check the address, and that this device is on the same network.",
  "hub.error.version": "The app and the hub are different versions. Update the older one.",
  "hub.error.updateApp": "This hub no longer works with this version of the app. Update the app.",
  "hub.error.updateHub": "This app is newer than the hub. Update the hub, then try again.",
  "hub.error.refused": "The hub said no: {message}",

  "hub.singleDevice":
    "This shop runs on this device only. Move it to a hub to use several tablets and phones together. Your menu, staff and sales are copied to the hub and stay on this device too.",
  "hub.address": "Hub address",
  "hub.setupCode": "Setup code (printed in the hub's log)",
  "hub.move": "Move this shop to a hub",
  "hub.connectedTo": "Connected to {name}",
  "hub.url": "Address: {url}",
  "hub.status.idle": "Up to date",
  "hub.status.syncing": "Syncing…",
  "hub.status.offline": "Can't reach the hub. Sales are kept here and sent when it's back.",
  "hub.status.error": "Sync stopped: {message}",
  "hub.status.stopped": "Sync stopped",
  "hub.searching": "Looking for the hub on this network…",
  "hub.live": "Live updates on",
  "hub.notLive": "Live updates off; checking again soon",
  "hub.lastSync": "Last synced {time}",
  "hub.pending": "Waiting to send: {count}",
  "hub.rejected": "Refused by the hub: {count}",
  "hub.syncNow": "Sync now",
  "hub.pair": "Pair a device",
  "hub.pairHint":
    "On the new device, choose Join an existing hub and scan this code, or type the address and code. The code works once, for 10 minutes.",
  "hub.pairCode": "Code {code}",
  "hub.pairExpires": "Expires at {time}",
  "hub.offlineBadge": "Hub offline",
  "hub.removedBadge": "Removed from hub",
  "hub.updateBadge": "Update needed",
  "hub.error.notThisHub":
    "The hub at that address doesn't know this device. Check the address, or pair this device again.",
  "hub.removed":
    "This device was removed from the hub. It keeps selling, and its sales wait here. To reconnect, ask an owner or manager for a pairing code.",
  "hub.rejoinCode": "Pairing code",
  "hub.rejoin": "Pair again",
  "hub.changeAddress": "Change hub address",
  "hub.changeAddressHint":
    "If the hub moved to a new address, enter it here. This device stays paired.",
  "hub.newAddress": "New hub address",
  "hub.useAddress": "Use this address",
  "hub.devices": "Devices",
  "hub.devices.show": "Show devices",
  "hub.devices.this": "This device",
  "hub.devices.removed": "Removed",
  "hub.devices.lastSeen": "Last seen {time}",
  "hub.devices.remove": "Remove",
  "hub.devices.confirm": "Remove {name}? It stops syncing at once. Its sales stay.",
  "hub.backOffice": "Back office",
  "hub.backOfficeHint":
    "Manage the menu, staff and reports in a browser. Get a code to sign in the first time, or if you forgot your password.",
  "hub.backOfficeGet": "Get a sign-in code",
  "hub.backOfficeCode":
    'Open {url} in a browser, choose "I have a code from the POS" and enter this code:',
  "hub.backOfficeExpires": "It works once, until {time}.",

  "checkout.other": "Other",
  "checkout.payWith": "{name} payment received",
  "checkout.referenceRequired": "Reference",
  "checkout.missingFields": "Fill in before payment: {fields}",

  "fields.title": "Order details",
  "fields.button": "Details",
  "fields.save": "Save",
  "fields.required": "{label} (required)",
  "fields.error.tooLong": "{label} is too long.",
  "fields.error.invalid": "{label} isn't valid.",

  "settings.hub": "Hub",

  "common.cancel": "Cancel",
  "common.done": "Done",
  "common.close": "Close",
  "common.confirm": "Confirm",
  "common.error": "Something went wrong: {message}",
} as const;

export const en = {
  ...enPos,
  ...enTables,
  ...enRetail,
  ...enStaff,
  ...enKitchen,
  ...enPayments,
  ...enEInvoice,
  ...enPrint,
  ...enOffice,
  ...enServer,
  ...enGuest,
  ...enGuestServer,
  ...enTill,
  ...enTillServer,
  ...enDisplay,
  ...enDisplayServer,
  ...enTheme,
  ...enStock,
} as const;

export type MessageKey = keyof typeof en;
export type PosKey = keyof typeof enPos;
export type TablesKey = keyof typeof enTables;
export type RetailKey = keyof typeof enRetail;
export type StaffKey = keyof typeof enStaff;
export type KitchenKey = keyof typeof enKitchen;
export type PaymentsKey = keyof typeof enPayments;
export type EInvoiceKey = keyof typeof enEInvoice;
export type PrintKey = keyof typeof enPrint;
export type OfficeKey = keyof typeof enOffice;
export type GuestKey = keyof typeof enGuest;
export type GuestServerKey = keyof typeof enGuestServer;
/** Every key the hub answers errors with; `enServer`'s are `BaseServerKey`. */
export type ServerKey =
  | keyof typeof enServer
  | GuestServerKey
  | keyof typeof enTillServer
  | keyof typeof enDisplayServer;
export type BaseServerKey = keyof typeof enServer;
