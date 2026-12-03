# 0035. Hub API versions and features

- Status: Accepted
- Date: 2026-10-30

## Context

Devices and hubs are updated at different times, and the project's policy is that adjacent
releases work together in both directions. Until now the app and the hub had to speak exactly
the same `HUB_API_VERSION`: the app refused any other number in the hub's info, and the hub
answered 426 to any other number in the `x-openkedai-api` header. The first bump (weighed items,
M15b, which change money under ADR 0030) would have stopped every device at once.

The other direction had no answer either. A newer app that uses a route or request field an
older hub doesn't have gets a 400 or 404, shown as an error. Answers are read leniently since
`v0.1.0-rc.2` (`lenient()`), so a hub can add fields to its info without breaking older apps.

`v0.1.0-rc.1` read answers strictly and no device or hub runs it any more, so the compatibility
baseline is rc.2, which carries this change. Nothing here is for rc.1.

## Decision

**The hub serves a range of API versions.**
- `packages/sync/src/version.ts` has `HUB_API_VERSION` (what this release speaks) and
  `HUB_MIN_API_VERSION` (the oldest the hub still serves). Both are 1 today.
- `GET /api/hub` gives `apiVersion` and `minApiVersion`. An info without `minApiVersion` serves
  its own version only.
- The hub answers a request whose header is outside its range with 426, a translated message
  (`server.version.updateApp` or `server.version.updateHub`) and `update: "app"` or `"hub"`. A
  request without the header is served as before: browsers, plugin webhooks, curl. `GET /api/hub`
  is answered whatever the header says, so a device can always read the range.
- `versionMismatch(version, range)` is the one rule both sides use: below the minimum, update the
  app; above the hub's version, update the hub; otherwise fine.
- A route that must answer older apps differently after a bump reads the request's version with
  `apiVersionOf(request)`.

**The app speaks one version.** It works with any hub whose range includes it.
- When it joins, moves to or changes its hub, `checkCompatible` says which side to update
  ("Update the app" or "Update the hub").
- While syncing, the hub's 426 stops the sync engine, as before. The register's button says
  **Update needed**, Settings → Hub shows the hub's message, and **Sync now** tries again (after
  the other side was updated). Selling and printing go on offline.
- The hub follower (ADR 0022) follows only a hub that serves the app's version.

**What a bump keeps serving depends on whether it changes money** (the maintainer, 2026-10-30).
- **A change to money (ADR 0030)** raises `HUB_MIN_API_VERSION` together with `HUB_API_VERSION`.
  An app on N − 1 would total the new events wrongly and show wrong totals without knowing, so the
  hub turns it away at once with "Update the app". It keeps selling offline, and its sales sync
  once it is updated.
- **Any other bump** leaves `HUB_MIN_API_VERSION` at N − 1 and keeps answering N − 1 apps as
  before, for at least a release. A later release raises the minimum.
- Release order stays hub first: an app on N with a hub still on N − 1 is told to update the hub.

**The hub lists its features.**
- `HUB_FEATURES` in `version.ts` is the typed list; `GET /api/hub` gives it as `features`. It is
  read as any strings, so a newer hub's names never make an older app refuse the answer;
  `hubFeatures(info)` keeps the names this release knows. No `features` means none.
- The app saves the list with its hub connection, so it is known offline, and asks again each
  time the live connection opens (after the hub was away, perhaps for an update). When the list
  changed it restarts its sync with it. A hub not asked yet has none.
- It starts with two names, for the hub areas the POS calls outside sync and pairing:
  - `qr-orders` (ADR 0028): without it the app doesn't ask for QR orders, and hides the QR button
    and screen;
  - `integrated-payments` (ADR 0027): without it there is no payment driver, so integrated payment
    types say they need a hub and can't start.
  Every hub from rc.2 has both. They are listed so the mechanism is used from the start, and so a
  hub that ever leaves one out is handled.
- Not flagged: the organization (ADR 0033) and staff hours and sold by (ADR 0034) reach the app as
  catalog rows and events, which older releases already read (lenient answers, ADR 0030).
  The kitchen display, the back office and the guest page are served by the hub itself, so they
  always match it.

**When a change adds a feature name.** When a release makes the app call a hub route, or send a
request field, that the previous release's hub doesn't have, it adds a name to `HUB_FEATURES`
and the app checks `hubHas(connection, name)` before showing or using it. Answers, catalog rows
and events need no name: they follow the additive rules. Names are lowercase words joined by
hyphens and are never renamed or reused. A name can leave the list only when the API version's
minimum moves past the release that added it, since every hub serving the app has it then.

**Pages the hub serves.** The kitchen display (`KitchenScreen`) treats a 426 as "outdated": it
stops and the page loads itself again from the hub, keeping unsent bumps. A back office tab left
open across an update says "The hub was updated. Reload this page."

**Not changed:** the mDNS record still carries only the hub's version (the follower reads the
range from the info), and the live connection carries no version: it only says when to sync, and
the requests that follow are checked.

## Consequences

- The first bump (M15b, weighed items) changes money, so it raises the minimum at once: apps
  from before it stop syncing (selling goes on) until they are updated. Its release notes must
  say so. A later bump that doesn't change money can ship without stopping devices.
- An app released before its hub, as store review allows, stops syncing until the hub is updated.
  It keeps selling, and says what to do. An app serving a range itself would avoid that, at the
  cost of speaking two protocols; not now.
- Each new hub capability a newer app depends on costs a name in `HUB_FEATURES` and a check in
  the app. Forgetting it shows up only against an older hub, which the previous-release test in
  `release.yml` is meant to catch.
- `HUB_MIN_API_VERSION` is a constant, not a setting: what a hub can serve is a property of its
  code.
