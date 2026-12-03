# Configuration

Every setting is an environment variable with a safe default; the hub needs none of them to run.
Set them in `compose.yaml` (Docker), `/etc/openkedai/openkedai.env` (Linux installer), or the
platform's settings page, then restart the hub.

## The basics

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | The one port for the back office, the API and live updates |
| `OPENKEDAI_HOST` | `0.0.0.0` | Interface to listen on; `127.0.0.1` behind a reverse proxy on the same machine |
| `OPENKEDAI_DATA_DIR` | `./data` (`/data` in the image) | The one data folder: shops, plugins, backups |
| `OPENKEDAI_HUB_NAME` | the machine's name | The name devices show for this hub |
| `OPENKEDAI_PUBLIC_URL` | this machine's network addresses | Address(es) devices should use, comma-separated, e.g. `https://pos.example.my`. On Render, Railway and Fly it comes from the platform |
| `OPENKEDAI_SETUP_CODE` | made on first start, kept, and printed in the log | The hub owner's key for adding shops. Set it only to a long random value |
| `OPENKEDAI_MDNS` | `on` (`off` on Render, Railway and Fly) | Announce the hub on the shop's network so devices find it |
| `OPENKEDAI_LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error`; logs are JSON lines on stdout |
| `OPENKEDAI_TRUST_PROXY` | `off` (one hop on Render, Railway and Fly) | Believe the client's address in `X-Forwarded-For` from a proxy in front: `on` (any), a number of proxies, or proxy addresses and ranges, comma-separated (e.g. `127.0.0.1,10.0.0.0/8`). Set it behind Caddy, nginx or a Cloudflare Tunnel, so limits count each guest rather than the proxy ([QR ordering](../qr-ordering.md)) |
| `OPENKEDAI_SOURCE_URL` | the public OpenKedai repository | Where this hub's source code is, linked as **Source code** from the back office, the kitchen display and the guest page. If you run a modified OpenKedai, the AGPL asks you to offer your changed source to the people who use it over the network: set this to where it is |
| `OPENKEDAI_SECURITY_HEADERS` | `on` | Send security headers with the hub's pages and answers: a Content-Security-Policy that lets the back office and kitchen display load only from the hub itself, no framing by other sites, `X-Content-Type-Options: nosniff`, a `Referrer-Policy` and a `Permissions-Policy`. No HSTS: a hub on the shop's network speaks plain HTTP. A proxy in front that adds its own policy doesn't break the pages (browsers apply both, and a page must pass each); set `off` only if your proxy manages these headers and you want its policy alone. The guest page's own stricter policy is always sent |

## Backups

See [Backups](backups.md).

| Variable | Default |
| --- | --- |
| `OPENKEDAI_BACKUP_INTERVAL_HOURS` | `24`; `0` turns snapshots off |
| `OPENKEDAI_BACKUP_KEEP` | `7` |
| `OPENKEDAI_BACKUP_AGE_RECIPIENT` | not set: snapshots are gzip only. An age public key (`age1…`), or several comma-separated, to encrypt snapshots and pre-update copies to; the private key stays off the hub. Needed with S3 |
| `OPENKEDAI_BACKUP_S3_URL` | not set: no copies leave the hub |
| `OPENKEDAI_BACKUP_S3_ACCESS_KEY_ID`, `OPENKEDAI_BACKUP_S3_SECRET_ACCESS_KEY` | needed with the URL, with `OPENKEDAI_BACKUP_AGE_RECIPIENT` |
| `OPENKEDAI_BACKUP_S3_REGION` | from the URL for AWS and Backblaze, else `us-east-1` |
| `OPENKEDAI_BACKUP_S3_PREFIX` | `openkedai/` |

## Plugins

See [Plugins](../plugins.md).

| Variable | Default |
| --- | --- |
| `OPENKEDAI_PLUGINS_DIR` | `<data>/plugins` |
| `OPENKEDAI_PLUGINS` | none: installed plugin packages or paths, comma-separated |
| `OPENKEDAI_PLUGINS_DISABLED` | none: plugin ids not to start, comma-separated |
| `OPENKEDAI_MYINVOIS` | `on`: the MyInvois e-invoices plugin is there for shops to switch on with their own keys; `off` leaves it out |
| `OPENKEDAI_MYINVOIS_ENV` | `production`; `sandbox` sends to MyInvois's sandbox, for testing with sandbox keys |

## Rarely needed

| Variable | Default |
| --- | --- |
| `OPENKEDAI_WEB_DIR` | the built back office next to the server |
| `OPENKEDAI_STRIPE_API_URL`, `OPENKEDAI_HITPAY_API_URL` | the providers' own APIs: only to try the payment plugins against `scripts/payment-emulator.ts` |
| `OPENKEDAI_MYINVOIS_API_URL` | MyInvois's own API: only to try e-invoices against `scripts/myinvois-emulator.ts` |
| `NODE_OPTIONS=--enable-source-maps` | off: readable stack traces, at about 75 MB more memory |
