# Self-hosting OpenKedai

A **hub** lets several tablets and phones work as one shop, and serves the web back office. The
POS app works without one (single-device mode); add a hub when a second device arrives, or when
you want the back office. See [Running a hub](../hub.md) for what it does.

The hub is one small program with one port (8080) and one data folder. It needs no database
server: each shop is a SQLite file. A $5 server, a Raspberry Pi or a mini PC at the shop runs it.

## Where to run it

| Where | Good for | Guide |
| --- | --- | --- |
| **A computer at the shop** (mini PC, Raspberry Pi 4/5, NAS) | Shops with several devices: everything keeps working when the internet is down | [Docker](docker.md) or [Linux installer](linux.md), then [On the shop's network](lan-hub.md) |
| **A cloud server** (any VPS, DigitalOcean Droplet) | One device or a few; the back office from anywhere | [Linux installer](linux.md), [Docker](docker.md), [DigitalOcean](digitalocean.md) |
| **A hosting platform** | No server to look after | [Fly.io](fly.md), [Render](render.md), [Railway](railway.md) |

A hub in the cloud works, but devices then need the internet to see each other's orders (a
waiter's phone sending to the counter, shared tables). Every device keeps selling and printing
when the hub can't be reached, and catches up afterwards. For a café or restaurant with several
devices, a hub at the shop is best.

## After it starts

1. Find the **setup code** in the hub's log (a line ending `Setup code: K7QM-2XPA`). It's the hub
   owner's key for adding shops; keep it to yourself.
2. Open the hub's address in a browser and choose **Set up a new shop**, or move an existing
   POS device's shop to it (**Settings → Hub**). See [the back office](../back-office.md).

## Looking after it

- **Backups:** the hub takes a snapshot of every shop every 24 hours and keeps the last 7. You can
  encrypt them to a key only you hold, and copy them to S3-compatible storage. See
  [Backups](backups.md).
- **Updates:** each guide says how. Updates run database changes on their own, after keeping a
  copy of each shop's file. Update the hub before the POS apps; see
  [Updating the hub and the apps](../hub.md).
- **Settings:** every setting has a safe default; see [Configuration](configuration.md).
- **HTTPS and remote access:** see [HTTPS and remote access](https.md).

## What it uses

Checked on every release (`pnpm budget`): under 150 MB of memory at idle (recent runs measure
about 85 MB), under 256 MB with a busy shop, almost no CPU when idle, a start in under a second,
and an image under 200 MB compressed.
