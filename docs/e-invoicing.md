# E-invoicing (MyInvois)

LHDN's MyInvois e-invoices name your business as the supplier and report your sales and tax.
With a [hub](hub.md), OpenKedai sends MyInvois a consolidated e-invoice of each month's sales, in
the first days of the next month, using your own MyInvois keys. Nothing is sent until you turn it
on.

## Do you need e-invoices?

Since August 2026, businesses with a yearly turnover below RM3 million don't need to issue
e-invoices. Businesses between RM3 million and RM5 million may send one consolidated e-invoice a
month for their sales until the end of 2027. Check LHDN's current guidelines, or ask your tax
adviser, for your own business.

## Fill in your business details

In the back office, open **E-invoicing**. Only an owner can change these details.

- **Registered name:** as registered with SSM. It may differ from your shop's name, which stays on
  receipts.
- **Tax identification number (TIN):** find it in MyTax, for example `C12345678900`.
- **Registered with** and **Registration number:** usually your SSM business registration
  number (the 12-digit one). A sole proprietor without one can use their MyKad number.
- **MSIC code:** the 5-digit industry code on your registration, for example `56302` for a
  coffee shop or `56101` for a restaurant. The business activity fills itself in.
- **Registered address:** up to three lines, the city, the 5-digit postcode and the state.

The phone number and SST number on e-invoices come from **Shop settings**. MyInvois needs a
phone number of 8 to 20 digits, so add one there if it's missing.

The page saves your details only when MyInvois would accept them, and tells you which field to
fix otherwise. Your devices get the details through the [hub](hub.md), like your other settings.


![The back office's E-invoicing page saying the details are ready for e-invoices, with the registered name, TIN, registration number, MSIC code and business activity filled in](images/en/office-einvoicing.jpg)

## Tax types

MyInvois reports each tax as a tax type. OpenKedai starts with these:

| Tax code | Reported as |
| --- | --- |
| `SR6`, `SR8` | Service tax |
| `ZR` | Tax exemption ("Zero-rated supply") |
| `EX` | Tax exemption ("Exempt supply") |
| `NT`, and every item when you aren't registered for SST | Not applicable |

They suit a café or restaurant registered for service tax. If you sell taxable goods (for
example a retail shop registered for sales tax), or your tax adviser says otherwise, change the
tax type for that tax code on the same page.

## Sending to MyInvois

You need a hub and your business details filled in (above).

1. In the [MyInvois portal](https://myinvois.hasil.gov.my), sign in as the business. Under
   **View Taxpayer Profile**, **Representatives**, choose **Register ERP**, give it a name (for
   example OpenKedai) and copy the **client ID** and **client secret**. MyInvois shows the secret
   only once.
2. In the back office, open **Plugins**, find **MyInvois e-invoices**, and enter the client ID and
   secret. The hub keeps the secret encrypted.
3. Choose the **day of the month to send**, from the 1st to the 7th (the 3rd by default).
   MyInvois expects a month's consolidated e-invoice within 7 days of its end.

From then on, the hub sends last month's sales on that day. A busy month becomes a few
e-invoices, each listing the receipts of a device's day by tax code. **E-invoicing** shows each
month: sent, being checked, accepted by MyInvois, or not accepted with MyInvois's reasons. After
fixing what MyInvois said, press **Send again**. **Send now** sends last month without waiting
for its day.

Refunds of a sale in the same month are deducted from that month's sales. If your tax adviser
prefers to report them separately, change **Refunds in the same month** in Plugins. Refunds of a
month already sent aren't reported yet.

Keep a copy of the hub's `plugin-secrets.key` with your backups: see
[Backups](self-hosting/backups.md).

## Not yet

- Individual e-invoices for customers who ask for one.
- Credit and refund notes, and cancelling an e-invoice.
- Shops without a hub: an export to upload in the MyInvois portal.
