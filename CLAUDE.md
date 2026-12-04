# CLAUDE.md

Guidance for AI coding agents (and humans) working in this repository.

OpenKedai is an AGPL-3.0, offline-first, self-hostable point of sale for Malaysian cafés,
restaurants, kiosks and small retail. Start with `README.md` and `CONTRIBUTING.md`; the user and
self-hosting docs are in `docs/`, and the decisions behind the design are in `docs/adr/`.

`docs/internal/` is the maintainers' notes (build brief, handoffs, research, the macOS task list):
the private repository `OpenKedai/internal`, cloned into that path by maintainers. It is
git-ignored here, never committed to this repository and never published. Outside contributors
won't have it, and nothing in this repository needs it; the steps below that use it say "if you
have the maintainers' notes".

## Start here

1. If you have the maintainers' notes: read the latest handoff note in `docs/internal/handoffs/`
   (newest date first), then the milestone you are working on in `docs/internal/build-brief.md`
   (from M10, under "Next phase") and the research it points to in `docs/internal/research/`.
   Without them, read the ADRs and public docs for the area you are changing.
2. Treat the test vectors in `packages/country-my/fixtures/vectors.json` as the source of truth.
   If a rule seems wrong, stop and ask a maintainer rather than "fixing" it silently.
3. Don't reopen a decision in `docs/adr/` without a maintainer.
4. On a Mac (Xcode, simulators, devices), work through `docs/internal/macos-tasks.md` if you have
   the maintainers' notes.

## Layout

```text
apps/pos         Expo (React Native) POS app for tablets and phones (iOS and Android)
apps/pos/modules Expo native modules: openkedai-printer (TCP 9100 on iOS/Android, Sunmi),
                 openkedai-discovery (mDNS browsing, to find and follow the hub), openkedai-keys
                 (hardware key presses for keyboard barcode scanners, ADR 0038), openkedai-scanner
                 (Android's camera view reading codes with CameraX and ZXing, ADR 0043)
apps/pos/e2e     Maestro flows on an Android emulator and an iOS simulator (README.md: running them)
apps/pos/src     pos/ (plain TS logic, tested in Node; pos/payments: integrated payments and their
                 attempt record, ADR 0027; search, scans, key-scanner, prices at the till and the
                 kind of register, ADR 0038; weight, scale labels, ADR 0039; stock, stock takes,
                 variants and the device's stock projection, ADR 0040; the customer display's
                 state and publisher, ADR 0041; receipt lookup, quantity entry, price check,
                 generated codes and labels, ADR 0042), app/ (Expo Router screens), register/
                 (also the weight sheet, price check, Qty pad), checkout/, split/, tables/ (floor
                 plan), guest/ (QR orders), attendance/ (staff hours, ADR 0034), stock/ (stock
                 screens), labels/, orders/ (receipt search), refund/, shift/, printing/,
                 discovery/, settings/, state/ (provider, hooks), ui/
apps/web         React + Vite back office (pages/, with pages/stock/ for ADR 0040), the kitchen
                 display at /kds (kds.html, src/kds/; ADR 0026), the guests' QR ordering page at
                 /guest/ (guest.html, src/guest/; ADR 0028) and the customer display at /display
                 (display.html, src/display/; ADR 0041), built to static files served by the
                 server. Colours come only from src/theme.css's tokens (light and dark;
                 src/theme.test.ts); public/theme.js applies a stored theme before the first frame
apps/server      Hub / self-hosted server: Node 22, Fastify, one port (8080)
packages/core    Pure domain: money, tax, rounding, events, projections, split bills and table
                 status (ADR 0025), kitchen station tickets (ADR 0026), payment attempts (ADR 0027),
                 barcode and SKU normalising and new products' defaults (ADR 0038), measured
                 quantities and scale labels (quantity/, catalog/scale.ts; ADR 0039), stock rows
                 and levels (stock/; ADR 0040), receipt codes, shop-made codes and shelf prices
                 (ADR 0042). No I/O, no deps
packages/country-my  Malaysia pack: JSON data + schema, fixtures/ with test vectors, MyInvois codes
                 and the business profile check (ADR 0029)
packages/events  Zod schemas for events (core can't depend on Zod), ULID event factory
packages/db      Drizzle schema + migrations, EventStore + adapters, shared contract suite, the
                 stock projector (stock/projector.ts; ADR 0040), catalog writes in short steps
                 (repos/pace.ts)
packages/sync    Hub protocol schemas, pairing codes, gzip, the device SyncEngine, finding a moved hub
                 (HubFollower, locateHub; ADR 0022)
packages/api-client  Typed client for the hub API (fetch + WebSocket); KitchenScreen, the kitchen
                 display's logic (pairing, live tickets, bumps kept while the hub is away);
                 CustomerDisplay, the customer display's (ADR 0041)
packages/escpos  ESC/POS byte builder, receipt/kitchen/test layouts, describe() for readable snapshots,
                 Chinese as images (Unifont) or GBK text (ADR 0021), barcodes (EAN-13, EAN-8,
                 Code 128) as images or GS k, and shelf labels (ADR 0042)
packages/printer Printer config + transport types, background PrintQueue with retry
packages/myinvois  LHDN MyInvois (ADR 0029, ADR 0032): the consolidated e-invoice document and its
                 parts, the API client, an emulator. Depends only on core and country-my; computes
                 no tax; no server, db or plugin code
packages/plugin-sdk  MIT, no deps: types and helpers for server plugins (ADR 0018, docs/plugins.md)
packages/i18n    Message catalogs: en, ms, zh-Hans (POS, printing, back office, hub errors), each
                 language with the same keys; a test fails on text written straight into JSX
examples/plugins Example server plugins; daily-tally doubles as a kernel test fixture
deploy           Dockerfile, compose.yaml, install.sh (Linux + systemd), fly.toml, DigitalOcean
                 cloud-init; render.yaml and railway.json sit at the root (ADR 0023)
scripts          A private workspace package: package-server (the run-time folder the image and
                 tarballs are made of), budget, stress, sim/ (real hub process, network-cutting
                 proxy, devices built on apps/pos/src/pos), compat/ (the previous release's devices
                 and hub, ADR 0036), docs-export (the docs site's pages), typecheck-fast,
                 virtual-printer, payment-emulator, myinvois-emulator, docs-shots (the guides'
                 screenshots from the real apps; docs-shots/manifest.ts and its manifest-*.ts
                 files list them, docs-shots/cafe.ts and retail.ts stage the shops), readme-banner
                 (the README's banners in .github/assets, light and dark)
apps/server/src/plugins  Plugin kernel: loader, event consumers, routes, settings, storage, jobs
apps/server/src/hub      Hub (ADR 0019): shops registry, pairing, event and catalog sync, live WebSocket, mDNS,
                         the kitchen display's feed (ADR 0026), integrated payments relayed to plugins (ADR 0027),
                         customer displays: their tokens, pairing and in-memory states (display*.ts; ADR 0041)
apps/server/src/guest    QR table ordering (ADR 0028): the customer area /guest/api, table and sitting codes,
                         parties, guest requests, the POS's /api/guest and the back office's routes, limits
apps/server/src/backup   Scheduled snapshots, the copy before migrations, S3 upload (built-in SigV4)
apps/server/src/payments Built-in payment plugins: Stripe card readers and HitPay DuitNow QR, with
                         emulators (ADR 0027)
apps/server/src/myinvois The built-in MyInvois plugin (ADR 0029) around packages/myinvois: settings,
                         the monthly job and its records, reading the shop's outlet and orders
apps/server/src/backoffice  Back office API (ADR 0020): accounts, sessions, setup wizard, menu, staff,
                         devices, reports, CSV, product import and export (ADR 0038; import/: other
                         systems' files, the .xlsx reader, presets, the mapping), stock and variants
                         (routes-stock.ts, routes-variants.ts; ADR 0040), the till's routes
                         (routes-till.ts); serves the built apps/web
apps/server/src/security-headers.ts  CSP and the other security headers on everything the hub serves
                         (OPENKEDAI_SECURITY_HEADERS)
.github/workflows  ci.yml (main and by hand), release.yml (v* tags: images, budget, stress, compat),
                 docs-site.yml (public docs changed on main: check the export, rebuild the site),
                 mobile-e2e.yml (the app built and driven by apps/pos/e2e on hosted runners)
docs/adr         Architecture decision records
docs/self-hosting  Guides per deploy channel, backups, HTTPS, every setting (configuration.md)
docs/site.json   The pages published at docs.openkedai.com, in sidebar order (ADR 0024)
docs/images      The guides' screenshots, docs/images/<lang>/<name>.jpg, made by pnpm docs-shots
docs/internal    The maintainers' notes, if cloned (private repo, git-ignored, never published)
```

Workspace packages are consumed as TypeScript source (`exports` points at `src/index.ts`).

## Commands

```sh
pnpm install            # node-linker=hoisted (see .npmrc) for Metro and autolinking
pnpm typecheck          # tsc --noEmit in every package (TypeScript 7)
pnpm typecheck:fast     # the same with tsrs, ~10x quicker: for while you work; tsc stays the gate
pnpm lint               # Biome lint + format check; pnpm lint:fix to apply fixes
pnpm test               # Vitest across packages/*, apps/server, apps/web; fails if packages/core
                        # coverage drops below 100%
pnpm build              # server bundle (esbuild) + back office (Vite)
pnpm check              # typecheck + lint + test + build: run before every push
pnpm check:full         # pnpm check + POS Metro bundle: run when apps/pos or its deps change
pnpm --filter @openkedai/server dev    # server on :8080 with reload
pnpm --filter @openkedai/web dev       # back office dev server, proxies /api to :8080
pnpm --filter @openkedai/pos start     # Expo dev server for the POS app
pnpm --filter @openkedai/pos bundle    # Metro bundle for iOS and Android (CI check)
pnpm --filter @openkedai/pos smoke:web # whole sale in a browser at tablet and phone sizes, then a
                                       # shop's register, weighing, the till's tools, the customer
                                       # display and stock (web-smoke-{retail,weighed,till,display,
                                       # stock}.mjs), screenshots in apps/pos/.smoke/ (no simulator
                                       # needed), the main flow also in dark at a tablet and a
                                       # phone size (dark-*); SMOKE_SCHEME=dark runs every part in
                                       # dark; SMOKE_PORT_BASE (default 8090) moves its twelve
                                       # ports (base to base + 11); each part runs alone too (see
                                       # the top of its file)
pnpm --filter @openkedai/web smoke     # back office in a browser against the real server build, in
                                       # three runs (laptop, phone, dark), screenshots in
                                       # apps/web/.smoke/; SMOKE_WEB_PORT (default 8095) moves the
                                       # hub and, 18 above it, the pretend MyInvois. The two smokes'
                                       # default ports overlap: run them one at a time, or move one
pnpm --filter @openkedai/db db:generate  # new migration after a schema change (also embeds it)
pnpm budget                             # resource budget against the built server (pnpm build first);
                                        # --image <tag> for the Docker image. Fails on a missed target
pnpm stress --minutes 6                 # 3 devices, 200 orders, network cut, hub killed; default 30 min
pnpm compat                             # the previous release's devices with this hub and the reverse
                                        # (ADR 0036); --against <tag>, --floor <tag>, --keep
docker build -f deploy/Dockerfile -t openkedai .   # the image (base: --build-arg NODE_IMAGE=…)
node scripts/virtual-printer.ts         # pretend network printer on :9100, prints jobs as text
node scripts/payment-emulator.ts        # pretend Stripe and HitPay APIs for the payment plugins
node scripts/myinvois-emulator.ts       # pretend MyInvois API for the e-invoice plugin
node scripts/docs-export.ts <out>       # the docs site's pages, Markdown copies, llms.txt, images
pnpm docs-shots                         # the guides' screenshots, after pnpm build and the POS's web
                                        # export (see the top of scripts/docs-shots.ts); --only <name>,
                                        # --lang ms; says which images changed
node scripts/readme-banner.ts           # the README's banners (.github/assets/banner-{light,dark}.png),
                                        # from the guides' screenshots and the POS smoke's dark-* ones
OPENKEDAI_TEST_MDNS=1 npx vitest run apps/server/src/hub/follow.test.ts  # hub found over real mDNS
                                        # (off by default: needs multicast on the machine)
node packages/escpos/scripts/build-cjk-font.ts unifont.hex  # rebuild the Chinese print font
```

## Never

- Use floating point for money, or format money anywhere except the money module.
- Put a network call (hub, cloud, telemetry, update check) on the path of taking, paying or
  printing an order.
- Compute tax, discounts or rounding outside `packages/core`, or hard-code a Malaysian rate
  outside `packages/country-my`.
- Edit or delete a stored event. Corrections are new events (void, refund).
- Change an event in a way an older release can't read (ADR 0030): only add optional payload
  fields or new types, and give anything that changes money an API version step.
- Add a dependency to `packages/core`; it stays pure TypeScript.
- Add a required external service to the server (database server, cache, queue, object
  storage). Optional is fine.
- Hand-edit the POS app's `ios/` or `android/` folders; native code goes in Expo modules and
  config plugins.
- Send any data off the device unless the owner has switched that feature on.
- Commit secrets, credentials or real customer data, anywhere. The repository is public: code,
  comments, commits and docs are read by anyone.
- Commit anything from `docs/internal/` into this repository, or quote or link it in public docs,
  code comments or commit messages. Changes to the notes are commits in the notes' own repository.
- Build tenant provisioning, billing or other hosted-only features here; they belong in the
  future private fork.
- Let a plugin change prices, tax, discounts or rounding, run plugin code on the POS app, or
  break `@openkedai/plugin-sdk` without bumping `PLUGIN_API_VERSION` (ADR 0018).

## Always

- Write the test first for anything touching money, tax or rounding.
- Keep files under ~400 lines; split by concern before they grow.
- Add a migration file for every schema change; never edit an applied migration.
- Give every new server setting a safe default and an environment variable, so zero-config
  deploys keep working, and list it in `docs/self-hosting/configuration.md`.
- Keep the resource budget green (`pnpm budget`, and on every release); if a change needs more
  memory or image size, say why in the PR.
- Write a short ADR in `docs/adr/` for any decision that's hard to reverse.
- Use Conventional Commits (`feat(core): …`, `fix(server): …`, `docs: …`, `chore: …`).
- If you have the maintainers' notes: keep `docs/internal/build-brief.md` in step with what's
  built, noting changes in the changelog at its end; at the end of each milestone, write a
  handoff note at `docs/internal/handoffs/YYYY-MM-DD-mN.md` (what was built, decisions taken,
  known issues, and what's next); and commit both in the notes' repository.
- Put any other working material (research, plans, scratch notes) in `docs/internal/` if you have
  it, otherwise in the pull request; never in public docs or this repository.
- Write public docs for docs.openkedai.com (ADR 0024): plain Markdown starting with `# Title`,
  relative `.md` links between pages, and every new page listed in `docs/site.json` (the test in
  `scripts/docs-site.test.ts` fails otherwise). Screenshots come from `pnpm docs-shots` (an entry
  in `scripts/docs-shots/manifest.ts`), never by hand, and each has alt text saying what it
  shows. The website and the docs site live in their own repos (`OpenKedai/website`,
  `OpenKedai/docs`); fix docs here, never there.
- When a change can only be checked on a Mac, in Xcode, on a simulator or on a device, add a
  task (status row plus steps and expected results) to `docs/internal/macos-tasks.md`, or, without
  the maintainers' notes, put the same steps and expected results in the pull request.
- Stamp every event and row with `tenantId` and `outletId`, even though the MVP has one of each.
- Use the i18n catalog for every user-facing string, in all three languages (`en`, `ms`,
  `zh-Hans`); the hub answers errors with `fail("server.…")` keys. A new English message needs
  its Malay and Chinese at the same time, and receipt labels must fit a 32-column line.
- Design POS screens for both tablet (landscape counter) and phone (portrait, one-handed order
  taking) sizes. Keep POS logic in `apps/pos/src/pos/` (plain TypeScript, tested in Node) and
  screens thin. After UI changes, run `smoke:web` and look at the screenshots.
- In `apps/web` (back office, kitchen display, customer display, guest page), take every colour
  from the tokens in `src/theme.css`, which have a light and a dark value: never a palette class
  (`bg-white`, `text-stone-600`) or a colour literal (`src/theme.test.ts` fails, and checks each
  text token's contrast in both themes). After changing a page, look at the smoke's `dark-*`
  screenshots too. QR codes stay on `bg-paper` (white in both themes).
- In `apps/pos`, take every colour from the theme's roles (`src/ui/theme.ts`, each with a light
  and a dark value): styles through `makeStyles((c) => …)` and loose colours through
  `useColors()` from `src/ui/use-theme.tsx`, never a colour literal or one theme's value
  (`src/ui/theme.test.ts` fails, and checks the roles' contrast in both themes). QR codes and
  barcodes stay on `paper` (white in both). After changing a screen, look at the smoke's `dark-*`
  screenshots too.
- A feature that makes a device call a hub route the previous hub lacks gets a name in
  `HUB_FEATURES` and is hidden until the hub lists it (`hubHas`, the back office's
  `useHubFeature`), as `customer-display` and `stock` are (ADR 0035).
- Prefer flexibility (ADR 0014): where a business rule has more than one reasonable practice,
  make it a setting with a sensible default instead of hard-coding one. Legal requirements stay
  fixed.

## Workflow

- One pull request (or commit series) per milestone. Don't start the next milestone until the
  current one's "done when" passes locally (`pnpm check:full`).
- CI minutes are limited (free GitHub tier), so GitHub Actions runs the full pipeline only on
  pushes to `main` (docs-only changes skipped) or by hand. Branches and pull requests get no CI:
  run `pnpm check` before every push, and `pnpm check:full` when the POS app changes.
- Releases: pushing a `v*` tag runs `release.yml` (multi-arch image, budget, stress, the
  compatibility test with the previous release, GitHub release). Runners come from the
  `LINUX_RUNNER` and `ARM_RUNNER` repository variables.
- Keep `ci.yml` lean: one job, no matrix, no scheduled runs. Anything heavier (multi-arch Docker
  images, the resource budget, the stress test, the compatibility test) belongs in
  `release.yml`, which runs on release tags or by hand, not on every push to `main`.
- `mobile-e2e.yml` builds the POS app for an emulator and a simulator and runs the Maestro flows;
  it runs by hand, or on a push to a `claude/**` branch that touches the app. Keep it out of `ci.yml`.
