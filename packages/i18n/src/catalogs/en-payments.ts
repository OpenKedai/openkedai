/**
 * English messages for payments (M12, ADR 0027): the owner's payment types and integrated
 * payments, on the POS and the back office. Part of the `en` catalog, kept apart so each
 * file stays short.
 */
export const enPayments = {
  "office.nav.payments": "Payments",
  "office.payments.title": "Payment types",
  "office.payments.hint":
    "Cash, card and DuitNow QR are always there. Add the terminals and QR codes your shop uses, so receipts and reports name them: for example Maybank card or DuitNow (Maybank QR).",
  "office.payments.empty": "No payment types of your own yet.",
  "office.payments.add": "Add payment type",
  "office.payments.name": "Name",
  "office.payments.nameHint": "As the cashier sees it, for example Maybank card.",
  "office.payments.method": "Counted as",
  "office.payments.reference": "Approval code",
  "office.payments.last4": "Card's last 4 digits",
  "office.payments.ask.none": "Don't ask",
  "office.payments.ask.optional": "Ask",
  "office.payments.ask.required": "Required",
  "office.payments.asks": "Approval code: {reference} · Last 4 digits: {last4}",
  "office.payments.integratedTitle": "Card readers and QR codes for the exact amount",
  "office.payments.integratedSteps":
    "Stripe card readers and HitPay DuitNow QR are set up in Plugins, with your own account's keys. The POS then takes the payment by itself, through this hub.",
  "office.payments.plugins": "Open Plugins",
  "pay.start": "Take payment",
  "pay.waitingCard": "Ask the customer to tap or insert their card on the reader.",
  "pay.waitingQr": "Ask the customer to scan this QR code with their banking or e-wallet app.",
  "pay.waiting": "Waiting for the payment…",
  "pay.unknown": "No answer yet: {reason}. Still checking.",
  "pay.declined": "Not paid: {reason}",
  "pay.declinedNoReason": "Not paid.",
  "pay.cancelled": "The payment was cancelled.",
  "pay.cancel": "Cancel payment",
  "pay.tryAnother": "Choose another way to pay",
  "pay.needsHub": "This payment needs the hub, which isn't connected now.",
  "pay.inProgress": "A payment on this order is still waiting for an answer.",
  "pay.resolveTitle": "Settle it by hand",
  "pay.resolveHint":
    "Only if the answer doesn't come: check the provider's dashboard or the customer's receipt first.",
  "pay.resolveReference": "Provider's reference",
  "pay.resolvePaid": "Customer paid",
  "pay.resolveNotPaid": "Not paid",
  "pay.last4": "Card's last 4 digits",
  "pay.last4Required": "Card's last 4 digits (required)",
  "pay.problem.referenceRequired": "Enter the approval code.",
  "pay.problem.referenceTooLong": "The approval code is too long.",
  "pay.problem.last4Required": "Enter the card's last 4 digits.",
  "pay.problem.last4Invalid": "Enter exactly 4 digits.",
  "settings.payments": "Payments",
  "settings.paymentTypes": "Payment types",
  "settings.paymentTypesHint":
    "The terminals and QR codes your shop uses, so receipts and reports name them.",
  "settings.paymentTypeAdd": "Add payment type",
  "settings.paymentTypesEmpty":
    "None yet. Cash, card and DuitNow QR are always offered at checkout.",
} as const;
