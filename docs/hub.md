# Running a hub

A hub lets several tablets and phones work as one shop. A waiter's phone opens a table that the
counter tablet charges, held orders show on every device, and the menu and staff are shared.
Every device keeps selling when the hub is down, and catches up when it is back.

One hub can serve several separate shops. Each shop's data stays in its own file, and devices
only ever see their own shop.

## Start a hub

Install it with Docker, the Linux installer or a hosting platform: see
[Self-hosting](self-hosting/README.md). For example, on a Linux machine at the shop:

```sh
curl -fsSL https://raw.githubusercontent.com/OpenKedai/openkedai/main/deploy/install.sh | sudo sh
```

From a clone of the repository, with Node.js 22: `pnpm install`, `pnpm build`, then
`node apps/server/dist/main.js` (data in `./data`).

The hub listens on port 8080. Its log prints a **setup code**:

```text
To add a shop to this hub, open it in a browser and choose Set up a new shop, or on the shop's
POS app go to Settings → Hub → Move this shop to a hub. Setup code: K7QM-2XPA
```

The setup code is the hub owner's key for adding shops, so keep it to yourself.

## Set up a new shop in the browser

Open the hub's address (for example `http://192.168.1.20:8080`) in a browser and choose **Set up
a new shop**. The wizard asks for the setup code, the shop's details and the owner's email and
password, then shows a QR code to pair the first device. See [the back office](back-office.md).

## Move a shop to the hub

On the shop's existing device (the one with its menu and sales):

1. Open **Settings → Hub**.
2. Enter the hub's address, for example `192.168.1.20` (port 8080 is assumed), and the setup
   code.
3. Tap **Move this shop to a hub**.

The device uploads its menu, staff and settings, then its sales, and keeps a copy of everything.
**Settings → Hub** then shows "Up to date" and "Live updates on".


![Settings → Hub on the counter tablet: connected to Kedai hub, up to date with live updates on, and Sync now, Pair a device and Change hub address below](images/en/pos-hub-connected.jpg)

## Add more devices

1. In the back office, open **Devices → Pair a device**, or on a device already on the hub, an
   owner or manager opens **Settings → Hub → Pair a device**. A QR code and a code such as
   `JY29-G2ZN` appear. The code works once, for 10 minutes.
2. On the new device, on the first screen, choose **Join an existing hub instead**. Scan the QR
   code, or type the hub's address and the code, and give the device a name. Hubs found on the
   network are listed under **Hubs on this network**; tap one to fill in its address.
3. Sign in with an existing staff PIN. The device gets its own code (T2, T3…) for receipt
   numbers.


![A new phone's Join a hub screen, with the hub's address, a pairing code and a name for the device filled in](images/en/pos-join-hub.jpg)

A device that already has sales of its own can't join another shop's hub. Use a new device, or
one that has never sold.

## Remove a device

In the back office, open **Devices**, pick the device and choose **Remove**; or on another device,
an owner or manager opens **Settings → Hub → Devices**. The removed device stops syncing at once
and says so. Its sales stay, and it can be paired again with a new code from **Settings → Hub**
on that device.

![The back office's Devices page: four devices with their codes T1 to T4, when each was last seen, and Rename and Remove](images/en/office-devices.jpg)

## Customer displays

A screen facing the customer (an old tablet or phone on a stand, a TV's browser) can show a
till's order as it is rung up, what is due and the change. It is served by the hub, so a shop
needs a hub to have one; put the hub on the shop's own network, because the till sends the
display a small update for every change. A display shows one till's order only, and nothing
about staff, notes or tables. To pair one, an owner or manager opens **Settings → Customer
display → Pair a display** on the till, or **Devices** in the back office. See [Customer display](customer-display.md).

A till offers **Settings → Customer display** only when its hub has the feature (a hub from the
same release or newer). An older hub simply doesn't show it.

## When the hub's address changes

Devices find their hub again on their own. When the hub stops answering, each device looks for
it on the shop's network (over mDNS) and follows it to its new address, usually within half a
minute of the hub coming back. **Settings → Hub** says "Looking for the hub on this network…"
meanwhile. Sales made in the meantime are sent once it's found.

A device only follows its own hub:
- each hub has an id, announced with it on the network;
- before sending its key, the device checks that the hub there really holds it.

Another hub on the same network, or something pretending to be the hub, is ignored (ADR 0022).

This needs the devices and the hub on the same network. mDNS doesn't cross routers or VLANs, and
some guest Wi-Fi blocks it. In those cases, or for a hub at an `https://` address, open
**Settings → Hub → Change hub address** on each device and enter the new address. Hubs found
nearby are listed there to tap. Before sending its key, the device checks that the hub there
already holds it (and has the same hub id, when the device knows it), then that the hub knows it
as this shop's device. It keeps its pairing. A fixed address in your router (a "DHCP
reservation") still saves devices the search.

## When the hub or the network is down

Devices sell, print and close shifts as usual. **Settings → Hub** shows what is waiting to be
sent, and a row under the register's top bar says the hub can't be reached (tap it for
**Settings → Hub**). When the hub is back, devices send what they have and fetch what they
missed. Nothing is lost and nothing is counted twice.

Menu and staff changes made on two devices while offline can overwrite each other: the first to
reach the hub wins. Sales never do.

## Updating the hub and the apps

Update the hub first, then the POS apps. A hub keeps working with the apps from the release
before it, so devices can update over the following days, and an app works with a hub from the
release before it too, unless that release's notes say otherwise. A release that changes how
bills are added up (for example items sold by weight) says so in its notes: after updating its
hub, update every device's app as well, because older apps stop syncing rather than show wrong
totals.

When a device and the hub can't work together, the device keeps selling and printing but stops
syncing, and a row under the register's top bar says **Update needed**. **Settings → Hub** says
which one to update:

- "This app is newer than the hub. Update the hub.": update the hub, then tap **Sync now** on
  the device.
- "This hub no longer works with this version of the app. Update the app.": update the app from
  its store (or install the new APK).

Nothing waiting on the device is lost: it is sent once both sides work together again.

The first public release, `v0.1.0-alpha.1`, works only with its own apps and hub. The test
builds before it (`v0.1.0-rc.1` and `rc.2`) were never made public, and it doesn't work with
them: it adds kinds of sale and of line (retail sales, items sold by weight or length) that
those older apps can't read or would add up wrongly. A hub or device still on such a build
needs updating, hub first. Devices that haven't been updated yet keep selling and printing,
show **Update needed**, and send their sales once their app is updated.

Kitchen screens and customer displays load themselves again after the hub is updated. A back office page left open
across an update asks you to reload it.

## Settings and backups

Every setting is an environment variable with a safe default; see
[Configuration](self-hosting/configuration.md). The hub takes a snapshot of every shop each day
and can copy it to S3-compatible storage; see [Backups](self-hosting/backups.md).

## Security

- Devices hold a token the hub gave them when they paired. The hub stores only a hash of it.
- On a shop LAN the hub speaks plain HTTP, so anyone on the same network could watch the
  traffic. Keep the hub on the shop's own network. To reach a hub over the internet, put HTTPS
  in front of it and set `OPENKEDAI_PUBLIC_URL` to the HTTPS address; see
  [HTTPS and remote access](self-hosting/https.md).
- Too many wrong setup or pairing codes from one address are refused for a while.
