/**
 * English back office messages for items sold by weight or length and scale labels (ADR 0039,
 * M15b Part C). Unit symbols (kg, l, m) are never translated.
 */
export const enOfficeWeighed = {
  "office.product.soldBy": "Sold by",
  "office.product.piece": "The piece",
  "office.product.kg": "Kilogram (kg)",
  "office.product.l": "Litre (l)",
  "office.product.m": "Metre (m)",
  "office.product.soldByHint":
    "The till asks for the weight or length, or reads it from a scale label.",
  "office.product.pricePer": "Price per {unit}",
  "office.product.tare": "Tare ({unit})",
  "office.product.tareHelp":
    "What the container weighs, in {unit}: 0.015 is 15 thousandths. Taken off when the till weighs with the container.",
  "office.product.tareError": "Write the tare in {unit} with at most three decimals, like 0.015.",
  "office.product.scaleCode": "Scale code",
  "office.product.scaleCodeHelp": "The item number set on the shop's scale, 1 to 999999.",
  "office.product.scaleCodeError": "A scale code is a number from 1 to 999999.",
  "office.product.measuredNoOpenPrice":
    "An item sold by weight or length always sells at its price per unit.",
  "office.menu.sharedScaleCode": "Same scale code as another item",
  "office.menu.sharedScaleCodes":
    "Some items share a scale code: {codes}. Give each item its own, so scale labels find the right one.",
  "office.menu.scaleCodeShort": "Scale {code}",
  "office.menu.searchWeighed": "Name, SKU, barcode or scale code",
  "office.import.scaleCode": "Scale {code}",
  "office.import.tare": "tare {tare}",
  "office.scale.title": "Scale labels",
  "office.scale.help":
    "A shop scale prints barcodes starting 20 to 29 that carry the item's scale code and its price or weight. Add a rule for each start your scales print.",
  "office.scale.none":
    "No rules: scale labels are off, and every barcode is looked up as a product code.",
  "office.scale.prefix": "Starts with",
  "office.scale.embedded": "Carries",
  "office.scale.price": "Price",
  "office.scale.weight": "Weight",
  "office.scale.layout": "Layout",
  "office.scale.layoutItem": "Item code {item} digits, value {value} digits",
  "office.scale.layoutItemCheck":
    "Item code {item} digits, price check digit, value {value} digits",
  "office.scale.decimals": "Decimals",
  "office.scale.example": "A value of 12345 reads as {value}.",
  "office.scale.add": "Add a rule",
  "office.scale.remove": "Remove the rule for {prefix}",
  "office.scale.test": "Try a barcode",
  "office.scale.testHint":
    "Type or scan a label from your scale to see how the till would read it with these rules.",
  "office.scale.reads.weight": "Scale code {item}: {name}, {quantity} × {unitPrice} = {amount}.",
  "office.scale.reads.price": "Scale code {item}: {name}, {price}.",
  "office.scale.reads.priceEstimate": "Scale code {item}: {name}, {price} (about {quantity}).",
  "office.scale.reads.unknownWeight":
    "Scale code {item}, weight {quantity}: no item has this scale code yet.",
  "office.scale.reads.unknownPrice":
    "Scale code {item}, price {price}: no item has this scale code yet.",
  "office.scale.reads.mismatch":
    "Scale code {item}: {name} is sold by the piece, but this label carries a weight.",
  "office.scale.reads.notLabel": "Not a scale label: the till looks it up as a product code.",
  "office.scale.reads.noRule":
    "No rule for barcodes starting {prefix}: the till looks it up as a product code.",
  "office.scale.reads.noValue":
    "This label's value is zero or too large, so the till won't read it.",
  "office.scale.reads.checkDigit":
    "The last digit (the check digit) doesn't match: check the number.",
  "office.scale.unsaved": "Read with the rules on screen; save to use them on the tills.",
  "office.scale.error.prefix": "Choose a start from 20 to 29.",
  "office.scale.error.embedded": "Choose whether the label carries a price or a weight.",
  "office.scale.error.layout": "Choose one of the layouts.",
  "office.scale.error.decimals": "A price has 0 to 2 decimals, a weight 0 to 3.",
  "office.scale.error.duplicatePrefix": "Each start can have one rule only.",
  "office.scale.error.title": "Scale labels: {problem}",
} as const;

export type OfficeWeighedKey = keyof typeof enOfficeWeighed;
