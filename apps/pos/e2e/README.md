# End-to-end flows

[Maestro](https://maestro.dev) flows that drive the real app on an Android emulator or an iOS
simulator, by the same text and test ids as the browser smoke (`scripts/web-smoke.mjs`).
`.github/workflows/mobile-e2e.yml` runs them on GitHub-hosted runners and keeps the screenshots,
recordings and logs as the run's artifacts.

One flow per feature, each starting from a cleared app with a new standalone shop
(`subflows/setup-shop.yaml`), with a screenshot at each step:

- `cash-sale.yaml`: two items (one with an option), a shift opened from checkout, exact cash, the
  receipt's total.
- `shift-z-report.yaml`: a shift opened from the staff menu, cash out, the count, the Z-report.
- `refund.yaml`: a cash sale refunded in full from its receipt.
- `retail-register.yaml`: the shop register: search, the Qty pad, a weighed item, cash.
- `tables-split.yaml`: a table added in Settings, its order split equally, two cash parts.
- `till-discount-hold.yaml`: a voided line, a 10% bill discount (each figure as
  `packages/core` computes it), the order held and recalled from Open orders, cash with rounding;
  then an order emptied by voiding and cancelled.
- `split-items.yaml`: a bill split by item (one item each, one shared), each part's total as
  `packages/core` computes it, paid in two cash parts.
- `refund-weighed.yaml`: a shop sale with a weighed line, found again by its receipt number
  under Open orders → Paid, reprinted (no printer: the till says so), then 0.250 kg of the
  0.750 kg refunded, the amount and the cash given back as `packages/core` computes them.
- `stock.yaml`: one item's stock on a single till: tracked from the item's form, received,
  adjusted, sold, refunded back on the shelf, counted in a stock take, and its level at each
  step, then the price check showing it.
- `staff-attendance.yaml`: a cashier added in Settings, the till locked and opened with her PIN,
  clocked in, a sale served by her, clocked out, then the owner back with hers.
- `dark-theme.yaml`: the app's dark theme chosen in Settings, then a sale in dark.
- `languages.yaml`: the set-up screen in Malay and Chinese.
- `camera-scan.yaml` (tag `camera`, Android): the shop register's camera scanner: the camera
  permission asked for and allowed, a sample item's EAN-13 read and added once (still one after
  five seconds in view), Stop. The emulator's back camera shows
  `fixtures/ean-0400000000022.png` (`-camera-back imagefile:<absolute path>`, four whole pixels
  per module).
- `join-scan.yaml` (tag `camera`, Android): the pairing screen's QR scanner opens and cancels.
- `hub.yaml` (tag `hub`): the shop moved to a real hub with its set-up code. It needs a hub:
  `scripts/hub.sh` builds and starts this repository's server on port 8080, and the scripts below
  run the flow only when `E2E_HUB_URL` says how the device reaches it (`http://10.0.2.2:8080` from
  an Android emulator, `http://localhost:8080` from an iOS simulator) with `E2E_HUB_SETUP_CODE`
  (`E2EH-2345` by default in `hub.sh`). With `E2E_DISCOVERY=1` (and the hub started with
  `E2E_HUB_MDNS=on`) it then finds the hub over mDNS with the discovery module, under Change hub
  address, and follows it there. Neither job does: an Android emulator's network carries no
  multicast, and on a hosted macOS runner the hub's announcements fail (`EHOSTUNREACH` to
  224.0.0.251:5353), so it needs a network that carries multicast: run it on a Mac of your own.
- `printer.yaml` (tag `printer`): a network printer added in Settings, its test print, then a
  sale's kitchen ticket (at Charge) and its receipt (by itself after payment, then from Print
  receipt), through the native printer module over TCP 9100 to `scripts/virtual-printer.ts`
  running on the machine. Run when `E2E_PRINTER_HOST` says how the device reaches it (`10.0.2.2`
  from an Android emulator, `127.0.0.1` from an iOS simulator) and the printer logs to
  `$E2E_OUT/printer.log`; afterwards `scripts/check-printer.mjs` fails the run unless that log has
  the test page, the kitchen ticket and both receipts with the shop, items and total.
- `keyboard-scanner.yaml` (tag `keys`, Android): a keyboard scanner through the native keys module:
  key presses and Enter sent with adb by `scripts/keys-server.mjs` (which `android.sh` starts; the
  flow asks it from `scripts/scan-keys.js`). Settings → Scanner's test with `input text` and with
  `input keyevent`, then a sample item scanned twice at the shop register and a code no item has
  (sent with `input text`, whose keys arrive together: one `input keyevent` call on a busy emulator
  can leave more than 50 ms between keys, and the app then takes the code as typing).
  Left out on iOS: a simulator takes no hardware key presses from a script.

Not covered, because a simulator can't do it: the camera on iOS (the `camera` flows are left out
there), a keyboard scanner on iOS, a hub found over mDNS from an Android emulator, a real printer
(Bluetooth, USB or Sunmi), card readers and haptics.

The same flows run on all four sizes: a phone and a tablet on each platform (the workflow's
`sizes` input: `usual` is an Android phone and an iPad, `swapped` an Android tablet and an
iPhone). Traps the subflows step around:

- On Android, `hideKeyboard` presses Back when no keyboard is up, which leaves the app at the
  register, so `subflows/hide-keyboard.yaml` follows a typed field only. It also closes iOS's
  first-use keyboard tip, which `ios.sh` marks as seen too.
- On iOS, an element scrolled out of a sheet's view, or under the keyboard, still counts as
  visible, so `scrollUntilVisible` doesn't move and a tap lands on whatever is drawn there (a
  sheet's buttons, a keyboard key, the status bar). `subflows/reveal.yaml` drags the page there
  instead (`scrollUntilVisible` on Android). An iPhone's number pad has no key to put it away, so
  `subflows/tap-away.yaml` taps a label on the page, which puts the keyboard away as a person would.
  For an element in the middle of a long sheet, `subflows/reveal-above.yaml` drags in short steps
  until it sits above the sheet's fixed buttons. On the set-up screen the keyboard's Next key takes
  the name field to the PIN, as a person would, rather than a tap on a PIN field it may cover.
- The order bar differs by size: a phone shows "View order · n items", a tablet its order beside
  the register with "Charge". `subflows/order-shows.yaml` waits for whichever is there.
- On a phone, Settings' sections are chips in a row that scrolls sideways; a chip half off the edge
  counts as visible but a tap at its middle misses. `subflows/settings-section.yaml` drags the row
  slowly until the section (its `MARKER` id) shows.
- A scroll still gliding takes the next tap as a stop: wait for it to settle before tapping.

The Android job also runs the scanner module's JVM tests and checks the release APK (R8, the build
the flows drive): it must ask for the camera and not the microphone or the overlay, and its dex
files must have no class from Google Play services, ML Kit or Firebase (`apkanalyzer` with R8's
mapping, so renamed classes count too). A debug build carries more classes and isn't checked.

## Running them locally

Install [Maestro](https://docs.maestro.dev/getting-started/installing-maestro), then build the app
with its JS bundle embedded (a release build) and start an emulator or a simulator.

Android (an x86_64 emulator; the release build is signed with the debug key unless you have an
upload key, see `release-signing.js`):

```sh
cd apps/pos
npx expo prebuild --platform android
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64)
bash e2e/scripts/android.sh   # installs the APK on the running emulator, then runs the flows
```

iOS (on a Mac with Xcode 26.4 or later):

```sh
cd apps/pos
npx expo prebuild --platform ios
(cd ios && xcodebuild -workspace OpenKedai.xcworkspace -scheme OpenKedai -configuration Release \
  -sdk iphonesimulator -derivedDataPath build CODE_SIGNING_ALLOWED=NO build)
bash e2e/scripts/ios.sh       # creates and boots a simulator, installs, runs the flows
```

`E2E_DEVICE` picks the simulator (default `iPhone 17 Pro`; the workflow uses an iPad unless
started with `sizes: swapped`). The newest iOS runtime is used; `E2E_RUNTIME` names another (an
identifier from `xcrun simctl list runtimes`) when the newest doesn't offer that model.
`maestro check-syntax <file>` checks a flow without a device: Maestro reads some values, such as a
scroll's direction, before any variable is filled in, so those can't come from `${…}`.

Both scripts put screenshots, a recording, the device's log and Maestro's debug output in
`apps/pos/.e2e/` (or `$E2E_OUT`). With an app already installed,
`maestro test --exclude-tags hub e2e/flows` is enough, or `maestro test e2e/flows/refund.yaml`
for one flow.
