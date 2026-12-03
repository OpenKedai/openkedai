# @openkedai/country-my

Malaysia's rules for OpenKedai, as data (see [ADR 0006](../../docs/adr/0006-country-rules-are-data.md)).

| File | What |
| --- | --- |
| `data/pack.json` | The country pack: currency, SST tax codes and rates, service charge defaults, 5-sen cash rounding, receipt fields |
| `schema/country-pack.schema.json` | JSON Schema for any country pack. Editors use it for autocomplete and checks |
| `fixtures/vectors.json` | Test vectors: bills with expected totals, SST per code and cash rounding, all in sen |

Rates are integer basis points (`600` = 6%) and amounts are integer sen (`1290` = RM12.90).
`packages/core` does the arithmetic; this package only describes the rules. The pack is checked
against the schema in this package's tests, and by `parseCountryPack` from `@openkedai/core`
when it loads.

A tax code's `name` is in English; `names` gives it in the app's other languages (`ms`,
`zh-Hans`) for screens, where `taxCodeName` from `@openkedai/core` picks one. Names are country
data like the rates, so they live here rather than in the message catalogs. Receipts print the
code, not the name.

## Test vectors

`fixtures/vectors.json` is the source of truth for Malaysia's bill rules. `packages/core` runs
every vector as a test, and any other implementation (a port, a report, an export) can check
itself against the same file.

Lines may carry a `unit` (`kg`, `l` or `m`, ADR 0039): their `quantity` is thousandths of it,
and `expected.lineAmounts` gives each line's amount, rounded half up once. The `scaleLabels`
section lists codes printed by shop scales with what the outlet's rules read from them (`null`:
not a scale label). Entries marked "proposed" wait for the maintainer's confirmation.

## Adding a country

Copy this package to `packages/country-<code>`, edit `data/pack.json` and write that country's
vectors. If a country needs a rule the pack format cannot express, open an issue first.
