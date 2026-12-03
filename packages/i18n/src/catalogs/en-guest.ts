/**
 * English messages for QR table ordering (ADR 0028): the guests' page at `/guest/`, the back
 * office's QR ordering page, the POS's QR orders screen and the printed table slip. Part of the
 * `en` catalog, kept apart so each file stays short.
 */
export const enGuest = {
  "guest.loading": "Loading the menu…",
  "guest.noCode": "Scan the QR code on your table to see the menu and order.",
  "guest.offline": "Can't reach the shop. Check your connection and try again.",
  "guest.retry": "Try again",
  "guest.table": "Table {name}",
  "guest.language": "Language",
  "guest.all": "All",
  "guest.add": "Add",
  "guest.addToOrder": "Add to order · {amount}",
  "guest.quantity": "Quantity",
  "guest.less": "One less",
  "guest.more": "One more",
  "guest.note": "Note for the kitchen",
  "guest.notePlaceholder": "For example: no chilli",
  "guest.required": "Choose {count}",
  "guest.upTo": "Choose up to {count}",
  "guest.between": "Choose {min} to {max}",
  "guest.close": "Close",
  "guest.viewOrder": "View order ({count})",
  "guest.yourOrder": "Your order",
  "guest.empty": "Nothing here yet. Tap an item to add it.",
  "guest.remove": "Remove",
  "guest.itemsTotal": "Items total",
  "guest.send": "Send to staff",
  "guest.sending": "Sending…",
  "guest.tooManyLines": "You can send up to {count} items at a time.",
  "guest.sent": "Sent. Staff will confirm your order shortly.",
  "guest.sentConfirmed": "Sent. Your order is confirmed.",
  "guest.prices.exclusive": "Prices are before SST.",
  "guest.prices.serviceCharge": "A {rate} service charge applies.",
  "guest.payAtCounter": "Pay at the counter when you're done.",
  "guest.state.paused": "Ordering by phone is paused. Please order with our staff.",
  "guest.state.seatFirst": "Please ask our staff to seat you, then order here.",
  "guest.orders": "Your orders",
  "guest.status.waiting": "Waiting for staff",
  "guest.status.accepted": "Confirmed",
  "guest.status.rejected": "Not accepted. Please ask our staff.",
  "guest.status.cancelled": "Cancelled",
  "guest.status.expired": "Not answered in time. Please ask our staff.",
  "guest.cancel": "Cancel",
  "guest.bill": "Your bill",
  "guest.billTotal": "Total so far",

  "office.nav.guest": "QR ordering",
  "office.guest.title": "QR ordering",
  "office.guest.hint":
    "Guests scan a QR code at their table, see the menu on their phone in their language and send their order. Staff confirm it on the POS, then it goes to the kitchen. Guests pay at the counter.",
  "office.guest.needsHttps":
    "QR ordering needs a public https:// address for this hub, so guests on mobile data can reach it. Set OPENKEDAI_PUBLIC_URL, or use a cloud deploy (see the QR ordering guide).",
  "office.guest.address": "Guests reach this hub at {url}",
  "office.guest.enabled": "Take orders by QR code",
  "office.guest.paused": "Pause: guests see the menu but can't send orders",
  "office.guest.autoAccept":
    "Send orders to the kitchen without staff confirming (only for guests staff have seated)",
  "office.guest.openTablesOnly": "Take orders only at tables where staff have opened an order",
  "office.guest.showBill": "Show guests their running bill",
  "office.guest.codes": "QR codes",
  "office.guest.codes.table": "A permanent code on each table",
  "office.guest.codes.tableHint":
    "Print them once and stick them on the tables. Each party sees only its own orders: once a party pays, the next guests start afresh.",
  "office.guest.codes.sitting": "A new code for each party, printed on the POS",
  "office.guest.codes.sittingHint":
    "Staff print a slip when they seat guests (QR orders, Print a table's code). It stops working once the party pays.",
  "office.guest.tables": "Table QR codes",
  "office.guest.noTables": "Set up your tables on the Tables page first.",
  "office.guest.print": "Print all",
  "office.guest.download": "Download",
  "office.guest.replace": "Replace code",
  "office.guest.replaceAll": "Replace all codes",
  "office.guest.confirmReplace":
    "The QR code on {name} will stop working and you'll need to print the new one. Replace it?",
  "office.guest.confirmReplaceAll":
    "Every table's QR code will stop working and you'll need to print new ones. Replace them all?",
  "office.guest.scan": "Scan to order",
  "office.guest.sittingCodes":
    "Codes are printed on the POS for each party, so there are none to print here.",

  "qr.title": "QR orders",
  "qr.button": "QR orders ({count})",
  "qr.waiting": "QR orders waiting to be confirmed: {count}",
  "qr.none": "No QR orders waiting.",
  "qr.accept": "Accept",
  "qr.reject": "Reject",
  "qr.confirmReject":
    "Reject this order from table {table}? The guests will be asked to order with staff.",
  "qr.table": "Table {name}",
  "qr.minutes": "{minutes} min ago",
  "qr.accepted": "Accepted and sent to the kitchen.",
  "qr.auto": "Accepted on its own",
  "qr.recent": "Accepted on their own",
  "qr.pause": "Pause QR orders",
  "qr.paused": "QR orders are paused. Guests can see the menu but can't send orders.",
  "qr.resume": "Resume QR orders",
  "qr.printHere": "Print QR orders accepted on their own on this device",
  "qr.printCode": "Print a table's code",
  "qr.chooseTable": "Which table are you seating?",
  "qr.codePrinted": "The code for table {table} is printing.",
  "qr.codeOnScreen": "No receipt printer here. Let the guests at table {table} scan this screen.",
  "qr.tableTaken":
    "Table {table} still has an open order ({total}, {minutes} min). Are these the same guests?",
  "qr.tableTakenMany": "Table {table} still has {count} open orders:",
  "qr.openOrderLine": "{total} · {minutes} min",
  "qr.sameAsLatest": "Are these the guests of the most recent one?",
  "qr.newGuestsNote":
    "New guests get an order of their own. Open orders stay as they are, for you to settle.",
  "qr.sameGuests": "Same guests",
  "qr.newGuests": "New guests",
  "qr.unavailable":
    "QR ordering is off. Owners switch it on in the back office (it needs the hub's https:// address).",

  "print.qr.title": "Scan to order",
  "print.qr.steps": "Choose on your phone and send. Staff confirm it. Pay at the counter.",
  "print.qr.stepsAuto":
    "Choose on your phone and send. It goes straight to the kitchen. Pay at the counter.",
  "print.qr.party": "This code is for your party only.",
} as const;

/** The hub's answers about QR ordering, in the language the page or app asks for. */
export const enGuestServer = {
  "server.guest.notFound": "This QR code doesn't work. Please ask our staff.",
  "server.guest.off": "Ordering by QR code is off at the moment. Please order with our staff.",
  "server.guest.slowDown": "Too many requests. Wait a minute and try again.",
  "server.guest.paused": "Ordering by phone is paused. Please order with our staff.",
  "server.guest.seatFirst": "Please ask our staff to seat you, then order here.",
  "server.guest.unavailable":
    "Something you chose is no longer on the menu. Check your order and try again.",
  "server.guest.choices": "Some choices don't match the menu. Check your order and try again.",
  "server.guest.tooManyWaiting":
    "Your table already has orders waiting for staff. Please wait until they're confirmed.",
  "server.guest.requestNotFound": "No such order request",
  "server.guest.alreadyDecided": "This order request was already answered",
  "server.guest.needsHttps":
    "QR ordering needs the hub's public https:// address (OPENKEDAI_PUBLIC_URL).",
  "server.guest.notSittingCodes":
    "This shop uses a permanent QR code on each table. Choose codes per party in the back office first.",
  "server.guest.noTable": "No such table",
} as const;
