# 0027. Payment types and integrated payments

- Status: Accepted
- Date: 2026-10-28

## Context

Most Malaysian shops take cards on a bank's terminal and QR payments from a static DuitNow QR,
then tell the POS what happened. Some want the POS to take the payment itself: a card reader that
gets the amount without retyping it, or a DuitNow QR for the exact amount that confirms itself.
That means calling a provider over the network while the customer waits, which ADR 0002 keeps
off the path of taking a payment. The maintainer allowed it for integrated payments, as long as
manual payment types always work.

The maintainers' research on payment terminals (not published) found:
- the self-serve providers with an API, Stripe and HitPay, both want their secret key kept on a
  server;
- Stripe's in-app SDK for Android is closed source, which the AGPL app can't include without an
  extra licence permission (the maintainer said no);
- an app can be killed mid-payment, and the classic way to charge a customer twice is to start a
  new payment while the first one's outcome is unknown.

## Decision

**Payment types the owner defines.**
- A payment type (`tenders` catalog rows) has a name, the method it counts as (card, DuitNow QR,
  e-wallet, other), and whether the cashier types an approval code and the card's last 4 digits
  (don't ask, ask, required).
- It is set up in the back office's Payments page or the POS's Settings, and syncs like the menu.
- It works offline on every device, like cash.

**Payments keep a few details, never card data.**
- `order.payment_recorded` gains optional `authCode`, `cardBrand`, `last4` (exactly 4 digits) and
  `provider { id, ref, terminalId? }`. They are optional fields on payload v1: no version was
  released yet.
- No raw provider answers are stored in events.
- Receipts print the approval code, the reference and the card's brand and last 4. Z-reports and
  sales reports list each payment type on its own row.

**Integrated payments go through the hub, taken by a plugin.**
- Plugin API 2 adds `api.payments({ start, status, cancel })`. A plugin marks the payment types it
  takes with `integrated: true`; the hub drops the flag for a plugin without a provider.
- The server still runs API 1 plugins.
- The hub answers paired devices on `POST /api/payments`, `GET /api/payments/:id` and
  `POST /api/payments/:id/cancel`. It keeps its own record of each attempt (`payment_attempts`) and
  never asks a provider to start an attempt twice.
- It passes the provider's id back on later calls. A throw, a timeout (10 s, under a device's 15 s wait for the hub) or a malformed answer
  becomes `unknown`.
- Provider keys are plugin settings on the hub, hidden from browsers once saved, or
  `OPENKEDAI_PLUGIN_<ID>_<KEY>` environment variables. They never reach a device.

**Two plugins come with the server, off until the owner enters a key:**
- **`stripe`, Stripe smart readers driven by the hub:**
  - one PaymentIntent per attempt, created with the attempt as its idempotency key, then handed to
    the reader with `process_payment_intent`;
  - the hub reads the intent, and the reader's action when it failed;
  - a decline or a reader that refuses cancels the intent, so it can't be charged later;
  - a cancel reports a tap that just got through as paid;
  - Stripe's API version is pinned. No SDK runs in the app.
- **`hitpay`, a HitPay DuitNow QR for the exact amount, and HitPay's Wi-Fi card terminals:**
  - a payment request with `generate_qr`, shown on the POS, or with `wifi_card_reader` and the
    terminal's id, which wakes the terminal with the amount;
  - its status is polled, so no webhook and no public address are needed;
  - a request counts as paid as soon as one of its payments succeeded: HitPay marks the request
    completed about a second later, and a cancel in between must not delete a paid request;
  - Bluetooth readers (WisePad 3) and the All-in-One only work with HitPay's own app; using them
    would need an app-to-app driver later.

**The POS keeps a record of each attempt.**
- Before asking the hub anything, the POS writes the attempt to its own database
  (`payment_attempts`, never synced). Its id becomes the payment's id, so the reducer refuses to
  record it twice.
- On start and on coming back to the app, it asks about every unsettled attempt and records those
  that were paid.
- While an attempt is unsettled, the order takes no other payment.
- What nobody can answer stays open on the order. An owner or manager settles it by hand: paid
  (with the provider's reference, after checking the provider's dashboard) or not paid.

**Testing without accounts.**
- Each provider has an emulator (`apps/server/src/payments/*-emulator.ts`). The tests run against
  it, and `scripts/payment-emulator.ts` serves it for trying things by hand.
- With `STRIPE_TEST_SECRET_KEY` or `HITPAY_SANDBOX_API_KEY` set, the same tests also run against
  the providers' sandboxes. Test keys only; the Stripe test refuses anything else.

## Consequences

- Manual payment types cover every terminal in Malaysia, offline.
- Integrated payments need the hub and the internet; when either is down, they are offered
  disabled and manual payment types remain.
- Third parties can add providers as plugins (Revenue Monster, Fiuu cloudECR, serial ECR bridges)
  without changing the POS. Same-device drivers (a provider's own app, like Fiuu VT) fit the POS's
  driver interface later.
- HitPay's sandbox has no DuitNow, so its last check is one small real payment.
- Refunds of integrated payments are recorded as before; the money goes back through the
  provider's dashboard. An integrated refund is later work.
- The hub keeps attempts it relays; old ones are not pruned yet.
