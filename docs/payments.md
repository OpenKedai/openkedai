# Payments

Cash, card and DuitNow QR are always on the POS. On top of those, a shop can add:

- **Its own payment types**, for the terminals and QR codes it already has: for example
  *Maybank card* or *DuitNow (Maybank QR)*. The cashier takes the payment on the bank's terminal
  as usual and picks the payment type on the POS, which can ask for the approval code and the
  card's last 4 digits. These work offline, on every device.
- **Integrated payments**, which the POS takes itself through the [hub](hub.md): a card terminal
  that gets the amount without retyping it ([Stripe](https://stripe.com/my/terminal) smart
  readers or [HitPay](https://hitpayapp.com/my) Wi-Fi terminals), or a HitPay DuitNow QR for the
  exact amount that confirms itself.

Receipts print the payment type, the approval code and the card's brand and last 4 digits, never
the card number. Z-reports and sales reports list each payment type on its own row.

## Your own payment types

Add them in the back office under **Payments**, or on the POS under **Settings → Payments** (an
owner or manager). Each has:

- **a name**, as the cashier and the receipt show it;
- **counted as**: card, DuitNow QR, e-wallet or other, for the reports and the cash count;
- **approval code**: don't ask, ask, or required;
- **card's last 4 digits**: don't ask, ask, or required (exactly 4 digits).

At checkout they are under **Other**. Changes reach every device like menu changes.


![The back office's Payments page with two payment types, Maybank card and DuitNow (Maybank QR)](images/en/office-payment-types.jpg)

![Checkout on the counter tablet: Other, Maybank card chosen, and the card's last 4 digits typed in](images/en/pos-pay-other.jpg)

## A Stripe card reader

For Stripe's smart readers (S700, S710 or WisePOS E), which connect to the internet on their own:

1. In your Stripe Dashboard, register the reader under **Terminal → Readers** and note its id
   (`tmr_…`). Copy your secret key under **Developers → API keys** (a restricted key with write
   access to PaymentIntents and Terminal works too).
2. In the back office, go to **Plugins → Stripe card reader**. Paste the key and the reader's id,
   tick **Take card payments on the reader**, and save.
3. On the POS, **Card reader** appears under **Other** at checkout. Tap **Take payment**: the
   amount shows on the reader, the customer taps or inserts their card, and the receipt follows.

Stripe in Malaysia takes Visa and Mastercard on its readers.

## A HitPay DuitNow QR for the exact amount

1. In your HitPay dashboard, copy your API key (**Settings → Payment Gateway → API Keys**).
2. In the back office, go to **Plugins → HitPay**. Paste the key, tick **Take DuitNow QR
   payments**, and save.
3. At checkout, choose **DuitNow QR (exact amount)** under **Other** and tap **Take payment**. The
   POS shows a QR code; once the customer pays, the receipt follows.

The hub asks HitPay every second or two whether the QR was paid, so the hub doesn't need a public
address. HitPay can't refund DuitNow payments.

## A HitPay card terminal

For HitPay's Wi-Fi terminals: the FlexiPOS sold in Malaysia (a Stripe S700 or S710 with HitPay's
app) and the WisePOS E. HitPay's All-in-One (Sunmi V3) and its Bluetooth readers (WisePad 3)
only work with HitPay's own app, not with other point of sale systems.

1. Connect the terminal to Wi-Fi, and put it in **In-Person Payment API** mode: on its login
   screen, open the menu at the top left and choose **In-Person Payment API**.
2. In the HitPay dashboard, find the terminal's id under **POS → Terminals**.
3. In the back office, go to **Plugins → HitPay**, paste the API key if it isn't there yet, enter
   the **Card terminal id**, and save.
4. At checkout, choose **Card terminal (HitPay)** under **Other** and tap **Take payment**. The
   amount shows on the terminal; the customer taps, inserts or swipes their card, and the receipt
   follows.

The POS receipt shows the payment as **Card terminal (HitPay)**, without the approval code or the
card's brand and last 4 digits. The terminal's own slip has them.

Ask HitPay to confirm the In-Person Payment API is open to your Malaysian account: its
documentation shows it for Singapore, the Philippines and Thailand.

## When something goes wrong

- **Declined, or the customer cancels on the reader:** nothing is recorded. Try again or choose
  another way to pay.
- **Cancel payment** stops a payment the customer hasn't made. If they paid at the last moment,
  the POS records it rather than cancelling it.
- **The app closed during a payment:** when it opens again, it asks how the payment went and
  records it if it was paid, once. The receipt prints by itself, as after any sale, when receipts
  do.
- **No answer** (the hub, the internet or the provider is down): the POS keeps asking, and the
  order takes no other payment meanwhile, so the customer can't pay twice. If the answer doesn't
  come, an owner or manager can settle it by hand: check the provider's dashboard, then choose
  **Customer paid** with the provider's reference, or **Not paid**.
- **Refunds** of card reader payments are recorded on the POS as usual; send the money back from
  your Stripe or HitPay dashboard.

Integrated payments need the hub and the internet. Without them, the payment types still show but
can't start, and cash, card and your own payment types keep working.

## Trying it without an account

Developers can try both without accounts against pretend Stripe and HitPay services:

```sh
node scripts/payment-emulator.ts
OPENKEDAI_STRIPE_API_URL=http://127.0.0.1:12111 \
OPENKEDAI_HITPAY_API_URL=http://127.0.0.1:12112 pnpm --filter @openkedai/server dev
```

The script prints the test keys and lets you tap a card or pay a QR by typing a word.

Writing your own payment plugin: see [Plugins](plugins.md#payment-providers).
