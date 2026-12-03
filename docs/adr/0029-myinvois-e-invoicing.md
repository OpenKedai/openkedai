# 0029. MyInvois e-invoicing

- Status: Accepted
- Date: 2026-10-28

## Context

LHDN's MyInvois requires e-invoices from businesses above a turnover threshold. Since August 2026
shops below RM3m are exempt, which covers most of OpenKedai's target shops. Shops at RM3m–5m need
only one consolidated e-invoice a month until the end of 2027. Bigger shops, and outlets of
larger groups, need it now. The research is in the maintainers' notes (not published).

An e-invoice names the shop as the supplier, with data OpenKedai didn't keep: the registered name,
TIN, registration number, MSIC code and a structured address. It also reports each tax code as a
MyInvois tax type, and each payment as a payment mode. Recording that data late would mean
e-invoices can't be built for months already sold, so the data comes first (phase 0), before
anything is submitted (M14).

## Decision

**The business profile is outlet data.** (Superseded 2026-10-29 by
[ADR 0033](0033-organization.md): the organization that owns the outlet holds it, and the outlet
keeps a copy for older releases.)
- One JSON column on the outlet, `business_profile` (migration `0012_business_profile`), typed
  `BusinessProfile` in `packages/core`: registered name, TIN, ID type and number, activity code
  and description, email, an address of 1–3 lines with city, postcode, state code and country,
  and per-tax-code overrides of the tax type. Null until the owner fills it in.
- The phone and the SST number stay the outlet's own fields; the receipt keeps printing the
  outlet's trading name and free-text address.
- It syncs to devices like the outlet's other settings, so a device can build the same
  documents (a single-device export comes later).
- Only an owner changes it, in the back office's **E-invoicing** page, and the hub stores it only
  when MyInvois would accept it. `packages/sync` checks the shape; `packages/country-my` checks the
  values (`checkBusinessProfile`): TIN and ID formats, a known MSIC code, a 5-digit postcode, a
  state code, a phone MyInvois can take, an SST number of at most 35 characters.

**MyInvois's codes are country data.** `packages/country-my` carries them, from LHDN's SDK:
- `data/myinvois.json`: the default tax type for each tax code, payment modes per payment method,
  classification codes, units, state codes and the general TINs;
- `data/msic.json`: the MSIC list (about 70 KB). The back office loads it only on the
  E-invoicing page.

Defaults until a tax adviser says otherwise, and each a setting per outlet (ADR 0014):
- `SR6` and `SR8` are service tax (`02`): F&B outlets register for service tax. A shop selling
  taxable goods changes `SR8` to sales tax (`01`).
- `ZR` and `EX` are exemptions (`E`), with "Zero-rated supply" and "Exempt supply" as the
  reasons. `NT` (and every item of an unregistered outlet) is not applicable (`06`).
- Payment modes: cash `01`, card `04` (the POS can't tell credit from debit), DuitNow QR `03`
  (a bank transfer), e-wallet `06`, other `08`.

**Submitting is a built-in plugin, `myinvois` (M14).**
- It runs on the hub only, in the background, and only after the owner enters the shop's own
  MyInvois client ID and secret in **Plugins**. Nothing is sent before that, and nothing on the
  path of taking, paying or printing an order waits on it. `OPENKEDAI_MYINVOIS=off` leaves it out
  of a hub entirely.
- It uses the plugin kernel's jobs, routes, settings and its own SQLite file (the documents it
  sent). It reads the shop's outlet and orders through the hub's own data, which the plugin SDK
  doesn't offer: a built-in plugin is server code. It computes no tax: the amounts come from
  core's consolidation (`consolidate`), the same bills the sales report and Z-reports add up.
- Settings marked secret are encrypted at rest by the kernel, with AES-256-GCM and a key in the
  data folder (`plugin-secrets.key`, kept out of backups). The Stripe and HitPay keys get the same.
  A secret the key can't open counts as not set.
- **What it sends:** one consolidated e-invoice a month (Specific Guideline §3.6), version 1.0
  without a signature, shaped like LHDN's consolidated sample:
  - the buyer is the general public (`EI00000000010`);
  - one line per receipt series (an outlet's device), day and tax code, quoting the receipt range
    and count, classification `004`, unit `C62`;
  - the untaxed service charge as an invoice-level charge, and cash rounding as
    `PayableRoundingAmount`;
  - at most 150 lines a document, so a busy month becomes several documents, each under
    MyInvois's 300 KB.
- **When:** a job every 30 minutes sends last month (Malaysian time) from a day the owner picks,
  1–7, default the 3rd, and then asks MyInvois how its check went. It is numbered
  `<outlet>-CON-<YYYYMM>-<n>`. A month that is refused or invalid waits for the owner, who fixes
  what MyInvois said and sends it again (the number gets `-<try>`). A busy MyInvois is retried
  after its `Retry-After`.
- **Refunds in the same month** are deducted from that month's sales by default; a setting leaves
  them for refund notes instead, until a tax adviser answers the question. Refunds of a month
  already sent wait for refund notes (later).
- Documents use version 1.0 (no digital signature). Signing (v1.1) waits until LHDN retires v1.0.
- Individual e-invoices on request, credit and refund notes, cancellation and the single-device
  export come later.

**Not in phase 0.**
- Product classification and unit codes: every line of a consolidated e-invoice uses `004` and
  `C62`. Individual e-invoices can add them to products later; they aren't historical, so adding
  them then costs nothing.
- Editing the profile on the POS: a single-device shop needs it only for the batch-upload export,
  which comes with that export.
- Receipt numbers are unchanged. A consolidated e-invoice quotes them as ranges per device and
  day. Whether daily numbers satisfy "serially numbered receipts" is a question for a tax
  adviser.

## Consequences

- Owners can fill in their business details now, and e-invoices can cover sales made from then on.
- The tax type defaults are a reasoned guess for F&B, not advice. The page says so, and an owner
  can change them per tax code without a new release.
- Every country pack that adds e-invoicing will need its own profile check; the profile's shape is
  generic enough to share.
- The back office grows by one page and a lazily loaded 24 KB (gzipped) chunk.
- A hub restored without `plugin-secrets.key` needs every plugin's secret entered again.
- The plugin can be checked without credentials against an emulator
  (`scripts/myinvois-emulator.ts`) that checks what matters the way MyInvois does, and against the
  sandbox when the session has its keys.
