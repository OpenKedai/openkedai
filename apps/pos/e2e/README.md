# End-to-end flows

[Maestro](https://maestro.dev) flows that drive the real app on an Android emulator or an iOS
simulator, by the same text and test ids as the browser smoke (`scripts/web-smoke.mjs`).
`.github/workflows/mobile-e2e.yml` runs them on GitHub-hosted runners and keeps the screenshots,
recordings and logs as the run's artifacts.

- `flows/cash-sale.yaml`: a new standalone shop (no hub), a PIN login, two items (one with an
  option), a shift opened from checkout, an exact cash payment and the receipt.

Not covered, because a simulator can't do it: the camera (pairing QR, barcode scans), a hub found
over mDNS on a shop's network, and printing to a real printer.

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

Both scripts put screenshots, a recording, the device's log and Maestro's debug output in
`apps/pos/.e2e/` (or `$E2E_OUT`). With an app already installed, `maestro test e2e/flows` is enough.
Each flow starts with `clearState`, so it sets the shop up from scratch every time.
