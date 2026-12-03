# @openkedai/myinvois

LHDN MyInvois e-invoicing for OpenKedai ([ADR 0029](../../docs/adr/0029-myinvois-e-invoicing.md),
[ADR 0032](../../docs/adr/0032-myinvois-package.md)): the documents MyInvois takes, a client for
its API, and an emulator of that API for tests. AGPL-3.0-only, like the rest of the repository.

It has no server, database or plugin code. The hub's built-in `myinvois` plugin
(`apps/server/src/myinvois/`) wraps it: settings, the monthly job, the records of what was sent,
and reading the shop's outlet and orders.

**It never computes tax.** Every amount comes from `@openkedai/core`'s consolidation
(`consolidate`, `consolidatedTotals`), the same bills the sales report and Z-reports add up. This
package only lays the amounts out as MyInvois wants them, and formats them with core's money
module. MyInvois's codes (tax types, classifications, units, state codes, MSIC) stay in
`@openkedai/country-my`.

## Public API

| Export | What |
| --- | --- |
| `consolidatedInvoice(input)` | A consolidated e-invoice (Specific Guideline §3.6) in MyInvois's JSON, version 1.0, unsigned. `input`: `ConsolidatedInvoiceInput` (number, issue time, period, `ConsolidatedDay`s from core, `Supplier`) |
| `documentsOf(days, max?)` | Splits days into groups of at most `MAX_LINES_PER_DOCUMENT` (150) lines, one document each |
| `MyInvoisClient` | Token (kept until a minute before it expires), `submit`, `submission` (status), `problems` (why a document is invalid). Options: `MyInvoisClientOptions` |
| `MYINVOIS_APIS`, `MyInvoisEnvironment` | The production and sandbox (preprod) addresses |
| `MyInvoisError`, `MyInvoisBusyError` | MyInvois answered an error (`status`, message); busy, with `retryAfter` seconds |
| `myInvoisEmulator(options?)` | An in-memory MyInvois: `fetch` for the client, `handle` for an HTTP server, `failNext`, `busyNext`, `documents()` |
| `FetchLike` | The part of `fetch` the client uses |
| `Supplier`, `Buyer`, `GENERAL_PUBLIC`, `InvoiceLine`, `TaxCategory`, `TaxSubtotal`, `TaxTotal`, `Charge`, `MonetaryTotal` | The parts of a document, for the individual e-invoices and notes to come |

The functions that lay those parts out (`src/ubl.ts`) stay inside the package until a second
kind of document uses them.

The client and the emulator use `node:crypto` (the document's hash), so they run on the hub. The
document builder itself has no Node imports.

## Tests

- `pnpm test` runs them with the rest of the repository.
- `fixtures/ubl-paths.json`: the field paths LHDN's own samples use; a document may use no others.
- `fixtures/consolidated-invoices.json`: consolidated e-invoices as built when the package was
  made. The builder must keep producing them to the byte.
- `src/sandbox.test.ts` submits a consolidated e-invoice to LHDN's sandbox when the environment
  has `MYINVOIS_SANDBOX_CLIENT_ID`, `MYINVOIS_SANDBOX_CLIENT_SECRET`, `MYINVOIS_SANDBOX_TIN` and
  `MYINVOIS_SANDBOX_BRN` (`MYINVOIS_SANDBOX_ID_TYPE` if not `BRN`); it is skipped without them.

## The emulator

```sh
node scripts/myinvois-emulator.ts [port]      # default 12113
OPENKEDAI_MYINVOIS_API_URL=http://127.0.0.1:12113 pnpm --filter @openkedai/server dev
```

Sign in with the client ID `myinvois-emulator-id` and the secret `myinvois-emulator-secret`; the
taxpayer's TIN is `C12345678900`. It checks what MyInvois checks that matters here (the hash, the
TIN, the issue time, duplicates, the size, the totals) and answers Valid or Invalid on the second
look at a submission.
