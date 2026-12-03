# 0032. The MyInvois package

- Status: Accepted
- Date: 2026-10-29

## Context

M14 built MyInvois (ADR 0029) inside the server app, in `apps/server/src/myinvois/`: the
consolidated e-invoice document, the API client, an emulator of the API, and the built-in plugin
around them (settings, the monthly job, the records of what was sent, reading the shop's data).

Only the plugin needs the server. The document, the client and the emulator are plain
TypeScript about MyInvois. Mixed in with the plugin, they are hard to reuse (the single-device
export, individual e-invoices, other tools that speak MyInvois) and hard to see the edges of: it
isn't obvious what they depend on, which matters if the maintainer ever wants to offer them under
another licence.

## Decision

**A workspace package, `@openkedai/myinvois` (`packages/myinvois`).**
- It holds the consolidated e-invoice (`consolidatedInvoice`, `documentsOf`), the parts it is
  built from (`src/ubl.ts`), the API client (`MyInvoisClient`), the emulator
  (`myInvoisEmulator`, served by `scripts/myinvois-emulator.ts`), their tests (including the
  sandbox test) and their fixtures.
- It is consumed as TypeScript source like the other packages, and is **AGPL-3.0-only** like the
  rest of the repository. ADR 0001 is unchanged.
- The plugin stays in the server (`apps/server/src/myinvois/`: `plugin.ts`, `index.ts`, `run.ts`,
  `records.ts`). It is the only part that touches the plugin SDK, the kernel, the database and the
  hub's data.
- The package has no server, database, plugin or framework code, and no npm dependencies.
- It still computes no tax: the amounts come from core's consolidation, as before.
- The document's parts are public types: `Supplier`, `Buyer` (the general public is
  `GENERAL_PUBLIC`), `InvoiceLine`, `TaxCategory`, `TaxSubtotal`, `TaxTotal`, `Charge` and
  `MonetaryTotal`. The functions that lay them out stay inside the package until a second kind
  of document uses them. No new document is built.

**What it uses from the rest of the repository**, kept narrow on purpose:
- `@openkedai/core`: `add`, `ZERO`, `formatDecimal` (money is formatted only by the money module)
  and `consolidatedTotals`; the types `Money`, `Period`, `ConsolidatedDay`, `BusinessProfile` and
  `BusinessAddress`. The tests also use `sen`.
- `@openkedai/country-my` (MyInvois's codes stay where ADR 0029 put them): `taxTypeFor`,
  `msicActivity`, `myInvoisPhone`, and from the `myInvois` data `defaultUnit`,
  `classification.consolidated` and `generalTins.consumer`.
- Node: `node:crypto` (`createHash`) and `Buffer` in the client and the emulator, for the
  document's hash and base64. The document builder has no Node imports.

**The HTTP helper.** The client used the payment plugins' `apps/server/src/payments/http.ts`. The
package now has its own `src/http.ts` (57 lines): `FetchLike`, `MyInvoisError` (was
`ProviderError`), `fetchJson` and `formBody`. The payment plugins keep theirs, unchanged. A shared
package for about 50 lines would have made the payment plugins and MyInvois depend on one more
thing each, and would have put a dependency back into this package's surface. Behaviour is the
same, including the token endpoint's error messages; only the error class's name changed.

## Consequences

- MyInvois's own code can be read, tested and reused without the server. `pnpm test` runs its
  tests as their own Vitest project.
- `fixtures/consolidated-invoices.json` keeps three consolidated e-invoices as built before the
  move was tidied; a test checks the builder still makes them to the byte.
- Two copies of a small fetch helper exist (payments and MyInvois). They can drift; each is
  tested with its own callers.
- `index.ts` exports the client and the emulator, which import `node:crypto`. A POS app that
  builds documents for the single-device export will need a subpath export of the builder alone
  (or a hash from Web Crypto).
- **A later relicence** (say MIT or Apache-2.0, to let other software reuse it) is now a small,
  clear job: the copyright holders' decision, plus replacing or relicensing the core and
  country-my symbols listed above (money helpers and formatting, the consolidation's totals and
  types, the business profile type, and the MyInvois code data and lookups). Nothing else in the
  package comes from the repository.
- **Individual e-invoices and credit or refund notes** (MyInvois phases B and C) go in this
  package, built from the exported parts: a `Buyer` from the request, `InvoiceLine`s from the
  order's lines with their tax (from core), and, for notes, a reference to the original
  e-invoice, which `ubl.ts` doesn't lay out yet. Line discounts would need a line-level charge
  or allowance, also not built yet. The plugin's job, records and routes stay in the server.
