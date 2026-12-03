/**
 * English messages for the customer display (ADR 0041): the display page (`display.*`), the POS's
 * Settings → Customer display (`settings.display.*`), the back office's pairing (`office.display.*`)
 * and the hub's errors (`enDisplayServer`). Part of the `en` catalog.
 */
export const enDisplay = {
  "display.title": "Customer display",
  "display.welcome": "Welcome",
  "display.subtotal": "Subtotal",
  "display.discount": "Discount",
  "display.serviceCharge": "Service charge {rate}",
  "display.tax": "{code} {rate}",
  "display.includesTax": "Includes {code} {amount}",
  "display.total": "Total",
  "display.due": "To pay",
  "display.part": "Part {number} of {count}",
  "display.tendered": "Cash",
  "display.change": "Change",
  "display.payOnReader": "Please pay on the card reader",
  "display.scanQr": "Scan with your banking app",
  "display.enterAmount": "Enter {amount}",
  "display.thanks": "Thank you!",
  "display.paid": "Paid {amount}",
  "display.moreLines": "and {count} more items",
  "display.offline": "Not connected to the shop's hub",
  "display.pairTitle": "Pair this display",
  "display.pairHint":
    "On the till it should follow, open Settings → Customer display → Pair a display, or Devices in the back office, and enter the code.",
  "display.code": "Pairing code",
  "display.name": "Name",
  "display.defaultName": "Customer display",
  "display.pair": "Pair",
  "display.removed": "This display was removed. Pair it again to use it.",
  "display.updating": "The hub was updated. Loading again…",
  "display.unpair": "Unpair",
  "display.fullScreen": "Full screen",
  "display.language": "Language",
  "display.connecting": "Connecting to the shop's hub…",
  "display.pairFailed": "That code didn't work. Check it, or make a new one.",
  "display.staffMenu": "Display menu",
  "display.unpairConfirm":
    "Unpair this display? It will need a new code from the till or the back office.",

  "settings.display": "Customer display",
  "settings.display.intro":
    "A screen facing the customer shows this till's order as you ring it up.",
  "settings.display.pair": "Pair a display",
  "settings.display.open": "On the display, open {address} and enter the code.",
  "settings.display.none": "No display follows this till.",
  "settings.display.needsHub": "A customer display needs a hub.",
  "settings.display.remove": "Remove",

  "office.display.add": "Add a customer display",
  "office.display.chooseTill": "Which till should it follow?",
  "office.display.kind": "Customer display · shows {till}",
  "office.display.steps":
    "On the display, open the address below in its browser, or scan the QR code with it, and enter the code. It then shows the chosen till's orders to customers.",
  "office.display.address": "Address to open on the display",
  "office.display.noTills": "Pair a till first: a customer display follows one till.",
} as const;

/** The hub's error answers for the customer display. */
export const enDisplayServer = {
  "server.display.notADisplay": "This isn't a customer display's key.",
  "server.display.noSuchRegister": "That till isn't in this shop.",
} as const;

export type DisplayKey = keyof typeof enDisplay;
export type DisplayServerKey = keyof typeof enDisplayServer;
