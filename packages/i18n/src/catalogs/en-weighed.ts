/**
 * English messages for items sold by weight or length and scale labels on the POS (ADR 0039).
 * Part of the `en` catalog through `enRetail`, kept apart so each file stays short. Unit symbols
 * (kg, l, m) are never translated; the names of units are.
 */
export const enWeighed = {
  "unit.piece": "Piece",
  "unit.kg": "Kilogram",
  "unit.l": "Litre",
  "unit.m": "Metre",
  "weigh.quantity.kg": "Weight (kg)",
  "weigh.quantity.l": "Volume (l)",
  "weigh.quantity.m": "Length (m)",
  "weigh.withContainer": "Weighed with the container (−{tare})",
  "weigh.add": "Add {amount}",
  "weigh.enter": "Enter the weight",
  "weigh.readScale": "Read the scale",
  "weigh.error.empty": "Enter the weight.",
  "weigh.error.format": "Enter a weight like 0.345.",
  "weigh.error.zero": "The weight must be more than zero.",
  "weigh.error.tooMuch": "At most 1,000 {unit} on one line.",
  "weigh.error.belowTare": "That's no more than the container.",
  "weigh.error.unstable": "The scale is still settling. Try again.",
  "weigh.error.otherUnit": "The scale weighs in another unit than this item.",
  "refund.howMuch": "How much to refund ({unit})",
  "refund.leftMeasure": "{quantity} can be refunded",
  "refund.tooMuch": "That's more than can be refunded ({quantity}).",
  "refund.all": "All",
  "scan.scaleUnknown": "No item has scale code {code}.",
  "scan.scaleMismatch": "{name} is sold by the piece, but this label carries a weight.",
  "product.soldBy": "Sold by",
  "product.pricePer": "Price per {unit} (RM)",
  "product.tare": "Tare ({unit})",
  "product.tareHelp":
    "The container's weight, taken off when weighed with it. Leave empty for none.",
  "product.tare.invalid": "Enter the container's weight like 0.015, or leave it empty.",
  "product.scaleCode": "Scale code",
  "product.scaleCodeHelp": "The item number set on the shop's scale, printed in its labels.",
  "product.scaleCode.invalid": "A scale code is a number from 1 to 999999.",
  "product.scaleCode.taken": "Scale code {code} already belongs to {product}.",
  "scale.title": "Scale labels",
  "scale.help":
    "Barcodes printed by a shop's scale start with 20 to 29 and carry an item's scale code and a price or a weight. Add a rule for each start your scales print.",
  "scale.empty": "No rules yet: scale labels are read as ordinary barcodes.",
  "scale.prefix": "Starts with",
  "scale.embedded": "The label carries",
  "scale.price": "Price",
  "scale.weight": "Weight",
  "scale.layout": "Layout",
  "scale.layoutHelp":
    "P: start, I: scale code, X: check digit (ignored), V: price or weight, C: check digit.",
  "scale.decimals": "Decimals",
  "scale.add": "Add a rule",
  "scale.remove": "Remove rule",
  "scale.test": "Try a code",
  "scale.reads": "Scale code {item}, {value}",
  "scale.readsNothing": "Not a scale label by these rules.",
  "scale.error.duplicatePrefix": "Each start can have one rule.",
  "scale.error.other": "This rule can't be saved. Check its layout and decimals.",
} as const;

export type WeighedKey = keyof typeof enWeighed;
