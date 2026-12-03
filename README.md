<p align="center">
  <a href="https://openkedai.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
      <img src=".github/assets/banner-light.png" width="100%" alt="OpenKedai, alpha: the point of sale that keeps selling, even offline. Free and open source, for Malaysian cafés, restaurants, kiosks and small retail. Shown: the app on a counter tablet and on a phone.">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://openkedai.com">Website</a> ·
  <a href="https://docs.openkedai.com">Docs</a> ·
  <a href="docs/self-hosting/README.md">Self-hosting</a> ·
  <a href="docs/plugins.md">Plugins</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: AGPL-3.0" src="https://img.shields.io/badge/licence-AGPL--3.0-b45309?labelColor=5a3a24"></a>
  <img alt="Status: alpha" src="https://img.shields.io/badge/status-alpha-c2620c?labelColor=5a3a24">
  <img alt="Works offline" src="https://img.shields.io/badge/works-offline-2f7d4f?labelColor=5a3a24">
  <img alt="Languages: English, Bahasa Melayu and Simplified Chinese" src="https://img.shields.io/badge/languages-EN%20%C2%B7%20BM%20%C2%B7%20%E4%B8%AD%E6%96%87-7c2d12?labelColor=5a3a24">
</p>

**OpenKedai is a free, open-source point of sale for Malaysian cafés, restaurants, kiosks and
small retail. It works offline, runs on the hardware you already have, and is yours to
self-host.**

> **Status: alpha.** Everything below is built and tested, but it hasn't run in a real shop yet,
> and it hasn't been checked on real phones, tablets, printers or scanners. Follow along, try it,
> and tell us what you need.

## Run a hub

```sh
# Docker (Linux, Raspberry Pi 4/5, NAS)
curl -fsSLO https://raw.githubusercontent.com/OpenKedai/openkedai/main/deploy/compose.yaml
docker compose up -d

# Or without Docker, as a system service
curl -fsSL https://raw.githubusercontent.com/OpenKedai/openkedai/main/deploy/install.sh | sudo sh
```

Both install the newest release, which is an alpha for now.

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/OpenKedai/openkedai)

Also on [Fly.io](docs/self-hosting/fly.md), [Railway](docs/self-hosting/railway.md) and
[DigitalOcean](docs/self-hosting/digitalocean.md). All the ways, and how to look after a hub:
[Self-hosting](docs/self-hosting/README.md).

<table>
  <tr><td width="33%"><a href="docs/kitchen-display.md"><img src="docs/images/en/kds-tickets.jpg" alt="The kitchen display: a station's screen with tickets of different ages"></a></td><td width="33%"><a href="docs/customer-display.md"><img src="docs/images/en/display-order.jpg" alt="The customer display beside the till: the lines as they're rung up and the total"></a></td><td width="33%"><a href="docs/back-office.md"><img src="docs/images/en/office-reports.jpg" alt="The web back office: the day's reports"></a></td></tr>
  <tr><td align="center"><sub>Kitchen display</sub></td><td align="center"><sub>Customer display</sub></td><td align="center"><sub>Web back office</sub></td></tr>
</table>

## What it is

- **A POS app for tablets and phones.** iPad, iPhone, Android tablets and phones, and Android
  all-in-one counter terminals. Use a tablet at the counter and phones to take orders at the
  table or in the queue.
- **Offline-first.** Taking orders, totalling, payment, printing receipts and closing a shift
  never wait on the internet. When the connection comes back, everything syncs.
- **Works alone or with a hub.** A small shop with one tablet needs no server at all. A busier
  shop adds a hub on its own network, a mini PC, Raspberry Pi, NAS or a cheap VPS, so several
  devices share orders and a web back office.
- **Built for Malaysia.** SST (6% and 8% codes), service charge, 5-sen cash rounding, DuitNow QR,
  receipts with your SST registration number, and English, Bahasa Melayu and 简体中文.
  Country rules are data, so other countries can be added as contributions.
- **Cheap and simple to self-host.** One container, one port, one data folder, no
  configuration required. Under 150 MB of memory. Backups every day, optionally encrypted and
  copied to any S3-compatible storage.

## Why

Most POS systems for small shops are subscriptions that hold your sales data on someone else's
server and stop working when the internet does. OpenKedai is free software under the
[GNU AGPL-3.0](LICENSE): you can run it, study it, change it and share it, and your data stays
where you put it. Plugins that add features to a self-hosted server may use any license
(see the plugin exception in `LICENSE`).

## What's built

**At the counter and the table**
- POS app: menu grid, cart, modifiers, dine-in and takeaway, hold and recall
- Checkout with cash (change and rounding), card, DuitNow QR and the shop's own payment types
- [Tables, split bills and refunds](docs/tables-and-split-bills.md): a live floor plan, splitting
  a bill equally, by item, by seat or by amount, moving items and tables, refunds by line
- [Integrated payments](docs/payments.md): Stripe and HitPay card terminals, and HitPay DuitNow QR
  for the exact amount
- [QR table ordering](docs/qr-ordering.md): guests order from their phones, staff confirm
- Receipt and kitchen-ticket [printing](docs/printing.md) on ESC/POS network printers and Sunmi
  devices
- A [kitchen display](docs/kitchen-display.md) and a [customer display](docs/customer-display.md)
  that run in any browser

**Shops that sell goods**
- [Selling goods](docs/retail.md): a shop register without tables, SKUs and barcodes, search,
  camera and USB or Bluetooth barcode scanners, prices entered at the till, quantities and a
  price check, items sold by weight or length with scale labels, receipts you scan to find the
  sale, and shelf labels with the shop's own barcodes
- [Stock](docs/stock.md): stock on hand, receiving, adjustments, stock takes by scanning or from
  a spreadsheet, refunds back on the shelf, variants, low-stock levels and stock value
- [Product import](docs/importing.md) from a spreadsheet or another system's export (StoreHub,
  Loyverse, Square, Shopify and more), CSV or Excel, and export

**Running the shop**
- Shifts with cash float and Z-reports, and [staff hours and sales by staff](docs/staff-hours.md)
- [Hub](docs/hub.md) with live sync between devices, and a [web back office](docs/back-office.md)
  for menus, stock, staff, settings and reports, in light or dark
- [LHDN MyInvois](docs/e-invoicing.md): a consolidated e-invoice of each month's sales
- English, Bahasa Melayu and 简体中文, on screen and on receipts

**Hosting and extending**
- One-command self-hosting with Docker, an install script, and one-click cloud deploys
- Server [plugins](docs/plugins.md) for integrations, extra payment types and receipt blocks

Next: a connected scale, recipes, individual e-invoices and credit notes, and more.

## Documentation

- Using OpenKedai: [running a hub](docs/hub.md),
  [tables and split bills](docs/tables-and-split-bills.md), [selling goods](docs/retail.md),
  [stock](docs/stock.md), [importing products](docs/importing.md),
  [kitchen display](docs/kitchen-display.md), [customer display](docs/customer-display.md),
  [payments](docs/payments.md),
  [QR table ordering](docs/qr-ordering.md), [e-invoicing](docs/e-invoicing.md),
  [the back office](docs/back-office.md), [staff hours](docs/staff-hours.md),
  [printing](docs/printing.md)
- [Self-hosting](docs/self-hosting/README.md): Docker, Linux, cloud platforms, backups, HTTPS,
  [every setting](docs/self-hosting/configuration.md)
- [Plugins](docs/plugins.md): writing and installing server plugins
- [Design decisions](docs/adr/README.md)

## Repository layout

| Path | What |
| --- | --- |
| `apps/pos` | POS app (Expo / React Native) for iOS and Android tablets and phones |
| `apps/web` | Back office web app (React + Vite), served by the server |
| `apps/server` | Hub and self-hosted server (Node.js, Fastify, SQLite) |
| `deploy` | Dockerfile, Compose file, Linux installer, Fly.io and DigitalOcean configs |
| `scripts` | Packaging, the resource budget check, the stress and compatibility tests, emulators |
| `packages/core` | Money, tax, rounding, events and projections, shared by every app |
| `packages/country-my` | Malaysia country pack: tax codes, rounding rules, test vectors |
| `packages/myinvois` | LHDN MyInvois e-invoices: the documents, the API client, an emulator |
| `packages/plugin-sdk` | Types and helpers for server plugins (MIT) |
| `packages/*` | Storage, sync, API client, printing, translations |
| `examples/plugins` | An example server plugin to copy (MIT) |
| `docs` | User and self-hosting guides, published at docs.openkedai.com |
| `docs/adr` | Architecture decision records |

## Development

You need Node.js 22 and pnpm 10 (`corepack enable` sets it up).

```sh
pnpm install
pnpm check            # typecheck, lint, test and build: run before you push
pnpm typecheck:fast   # a much quicker type check while you work
```

Run the server and back office:

```sh
pnpm --filter @openkedai/server dev   # http://localhost:8080/health
pnpm --filter @openkedai/web dev      # back office dev server
```

Without a simulator, `pnpm --filter @openkedai/pos smoke:web` runs a whole sale in a browser at
tablet and phone sizes and saves screenshots to `apps/pos/.smoke/`.
`pnpm --filter @openkedai/web smoke` does the same for the back office (`apps/web/.smoke/`).

Check the hub against its resource budget, or put it through three devices, a network cut and
a crash:

```sh
pnpm build && pnpm budget
pnpm stress --minutes 6
pnpm compat           # the previous release's apps with this hub, and the reverse
```

Run the POS app in a simulator (needs Xcode or Android Studio):

```sh
pnpm --filter @openkedai/pos ios
pnpm --filter @openkedai/pos android
```

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first, including the
note on the contributor licence agreement. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## License

OpenKedai is licensed under the [GNU Affero General Public License v3.0 only](LICENSE), with
additional permissions that allow the app to be distributed through the Apple App Store and
Google Play, let plugins use any license, and let the Android app include Sunmi's printer
libraries. The plugin SDK, `@openkedai/plugin-sdk`, and the example plugin in
`examples/plugins/daily-tally` are MIT, each with its own `LICENSE` file.

OpenKedai will always be available under the AGPL-3.0. That promise is written into the
[contributor licence agreement](CLA.md), so it binds the project, not just this page.

"OpenKedai" and its logos are trademarks; see the [trademark policy](TRADEMARKS.md) for how you
can use them.
