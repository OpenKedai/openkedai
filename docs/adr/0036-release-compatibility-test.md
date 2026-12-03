# 0036. The release compatibility test

- Status: Accepted
- Date: 2026-10-30

## Context

Adjacent releases must work together in both directions: a hub with apps from the previous
release, and an app with a hub from the previous release.
Unit tests can't check this on their own. They run one checkout's code, and can only imagine
what the previous release did. Testing on devices found by hand that `v0.1.0-rc.1` apps stop
syncing against a hub from `main`: rc.1 reads hub answers strictly, and the organization fields
(ADR 0033) broke its catalog sync. ADR 0030 and ADR 0033 had assumed the previous release
already read answers leniently.

The test has to run two releases' code side by side. Each side must run its own release's
TypeScript, the POS logic (`apps/pos/src/pos`), api-client and sync engine on the devices' side,
and the built server on the hub's side. The orchestrating script always comes from the newer
release, so it drives code it wasn't written with.

## Decision

**A script, run by `release.yml`.** `pnpm compat` (`scripts/compat.ts`) checks out the previous
release into a temporary git worktree, installs it, builds both hubs and runs one short scenario
each way:
1. the previous release's devices with this commit's hub;
2. this commit's devices with the previous release's hub.

In each, a device sets up a shop, moves it to the hub, sells and syncs. A second device pairs,
sells and syncs, then changes a product. Both devices and the hub must then agree on the orders,
the events and the catalog revision. No sync error and no refused event is allowed. It takes
about half a minute with warm caches. The `compat` job in `release.yml` runs it before Publish.
`ci.yml` doesn't.

**Which release.** The newest `v*` tag in this commit's history, before this commit's own tag
on a release build. It must be at or above a floor, `COMPAT_FLOOR` in `scripts/compat/tags.ts`,
now `v0.1.0-rc.2`. The maintainer decided rc.1 doesn't count: it can't read newer hub answers,
and no device or hub runs it. With no release at or above the floor, the test passes and says
"skipped". `--against <ref>` names a release, and the floor still applies to version tags.
`--floor` overrides the floor.

**The cross-version contract.** The hub side needs no new contract. The script runs the other
checkout's `pnpm --filter @openkedai/server build` and starts `node apps/server/dist/main.js`
with the environment variables every release reads (`OPENKEDAI_DATA_DIR`, `PORT`,
`OPENKEDAI_HOST`, `OPENKEDAI_MDNS`, `OPENKEDAI_SETUP_CODE`, `OPENKEDAI_PUBLIC_URL`). It then waits
for `/health`.

The devices' side is `scripts/compat/device.ts`, contract 1:
- It runs from a checkout's root with that checkout's `tsx`, one process holding the scenario's
  devices.
- It prints one hello line, `{"hello":"openkedai-compat-device","contract":1}`.
- It then answers each JSON request line on stdin with one JSON line on stdout.
- Commands: `first`, `join`, `startSync`, `openShift`, `sell`, `sync`, `editProduct`, `state`,
  `hub`, `close`. The file lists their fields.
- It is built on `scripts/sim/device.ts`, as the stress test and the resource budget are.
- When a hub answer can't be read, the error comes with a diagnosis: the last answer from each
  endpoint, checked against that release's own schemas.

**The contract only grows.** A newer release's test drives an older release's copy of this file:
- New commands and new optional fields may be added, with `contract` raised when commands are
  added.
- Nothing is renamed or removed.
- The test refuses a devices' side with a lower contract than it needs. A test that needs a new
  command must keep working, without that command, against a release that lacks it.

**Bootstrapping.** Releases tagged before this file existed (rc.1 today) don't have it. The test
copies its own `scripts/compat/device.ts` into such a checkout. That works because contract 1
uses only what those releases already had: `SimDevice` from `scripts/sim/device.ts`, the POS's
`context` and `hub` modules, `loadCatalog`, `saveProduct` and `getLocalSetting` from
`@openkedai/db`, and `SYNC_KEYS` and the answer schemas from `@openkedai/sync`. From the first
release that ships this file (rc.2), each release brings its own copy. The next release's test
drives this release's code through it.

## Consequences

- This class of problem, where a newer hub's answer breaks an older app or the reverse, fails
  a release before it is published, not in device testing. Run against rc.1 with `--floor v0.1.0-rc.1`,
  direction 1 fails at the first sync with `unrecognized_keys` at `rows.organizations` and
  `rows.outlets.0.organizationId` in `GET /api/catalog`.
- The scenario covers sync, pairing, selling and catalog changes. It doesn't cover the back
  office, the guest pages, the kitchen display, payments or plugins. Those can become new
  commands later.
- The release workflow installs a second checkout's dependencies. The pnpm store cache makes that
  quick, and the job stays within a few minutes.
- What crosses versions is the JSON protocol and the hub's start-up: the server's build command,
  its entry point, the environment variables above and `/health`. Each release's `device.ts`
  imports its own `scripts/sim/device.ts` and POS modules, so those stay free to change. Only
  the bootstrap copy runs this release's file on an older release's modules, and with the floor
  at rc.2 it is used only when `--floor` goes below it.
- If a release can't serve the contract or start that way any more, the test fails clearly at
  "start the hub", "start the devices" or the first command. The fix goes in the newer release:
  it adapts, or the floor is raised past the older release with the maintainer.
- Raising the floor is the maintainer's decision, recorded in the release notes.

## Note (2026-12-03): the first public release

The public repository starts from a single commit of the first alpha, `v0.1.0-alpha.1`, with no
earlier tags: the `v0.1.0-rc.N` builds stay in the private archive. `COMPAT_FLOOR` is now
`v0.1.0-alpha.1`, so the alpha's own release passes with "skipped: no release before
v0.1.0-alpha.1", and the next release checks against it. A release tag below the floor fails the
test instead of skipping, since it could never be checked. The decision above stands.
