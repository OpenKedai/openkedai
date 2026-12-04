# 0043. Android camera scanning without Google's ML Kit

- Status: Accepted
- Date: 2026-12-03

## Context

The POS app reads codes with the camera in two places: the QR code that pairs a device with a hub
(ADR 0019), and product and receipt barcodes at the register, in a stock take and in the receipt
search (ADR 0038, ADR 0042). Both used expo-camera's `CameraView` and its `onBarcodeScanned`.

On iOS expo-camera decodes with Apple's AVFoundation (and ZXingObjC). On Android it uses Google's
ML Kit barcode scanner, which brings into the APK:

- `com.google.mlkit:barcode-scanning` with its bundled model: a native library
  (`libbarhopper_v3.so`, about 5 MB per architecture) and three TensorFlow Lite files;
- `play-services-code-scanner`, Google's scanner screen, which the app never used;
- ML Kit's common libraries, and Google Play services' base, basement, tasks and dynamite;
- Google's data transport and Firebase components, the path ML Kit uses to send usage metrics to
  Google, with no documented way to switch it off;
- a manifest entry asking Google Play services to download ML Kit's barcode module onto the
  device.

That conflicts with two rules. Nothing leaves the device unless the owner switches that feature on
(ADR 0008, CLAUDE.md). And `LICENSE` grants additional permissions for the app stores and for
Sunmi's printer libraries (ADR 0037), none for ML Kit, which is proprietary and published only as
binaries; nobody distributing the Android build could provide its Corresponding Source.

Keyboard barcode scanners (USB, Bluetooth) don't use the camera and were never affected.

## Decision

**On Android the app reads codes with its own camera view, decoding with ZXing on the device.**

- A new Expo module, `apps/pos/modules/openkedai-scanner` (Android only), renders a CameraX preview
  and decodes CameraX's frames with ZXing's core decoders (`com.google.zxing:core`, Apache-2.0,
  pure Java: no native code, no model, no network). It reads only the types the screen asks for,
  on a background thread, keeping only the newest frame; it tries the frame the way up the person
  sees it, then turned a quarter (bars read only across, and ZXing's QR detector occasionally
  misreads a symbol one way up that it reads the other), each way with ZXing's local-threshold
  binarizer and then its global one. It holds the camera only while the view is in a window and
  the app is in front.
- Each sighting carries when the view received the frame, on Android's monotonic
  elapsed-realtime clock, and the count-once rule uses that time instead of when the screen's
  JavaScript handled it: a JavaScript stall of more than a second (measured at 1.4 s on an
  emulator, right after an item was added) otherwise made a code held in view count twice.
  CameraX's own frame timestamp isn't used, because its clock differs between camera drivers and
  on the emulator's it hardly moved. iOS and the web count by arrival time, as before.
  Sightings aren't coalesced, since keeping only the newest during a stall leaves a gap that looks
  like the code left the view. Stopping the scanner keeps the rule's state, because sightings
  already on their way arrive after Stop; starting it again clears the state.
- Every frame with a code sends `onCode` with the text and type, in expo-camera's names, as
  `onBarcodeScanned` did. The screens use one component, `src/ui/CodeScanner`, which is
  expo-camera's `CameraView` on iOS and the web build and the new view on Android
  (`CodeScanner.android.tsx`). Counting a sighting once stays in `src/pos/camera-scan.ts`.
- The decode step is a plain function over the frame's luminance plane, tested on the JVM with
  codes drawn by ZXing's own writers (`./gradlew :openkedai-scanner:testDebugUnitTest` after a
  prebuild).
- expo-camera stays: it asks for the camera permission on every platform and scans on iOS. On
  Android its ML Kit scanners are switched off with its Gradle properties
  `expo.camera.barcode-scanner-enabled` and `expo.camera.document-scanner-enabled`, set by the
  `camera-scanners.js` config plugin, which also removes ML Kit's module-download manifest entry.
  expo-camera's own `barcodeScannerEnabled` option isn't used because it would also switch off
  the iOS scanner. The properties are read only when expo-camera is built from source, which
  package.json asks for on Android.
- The module uses the same CameraX version as expo-camera, so the APK carries one copy.

ZXing was chosen over zxing-cpp, which reads damaged and small codes better and faster, because
ZXing's core is pure Java (zxing-cpp adds a native library per architecture and a JNI layer to
maintain) and is the long-standing, widely used choice. Patching expo-camera's Android code was
rejected: a fork of a dependency to carry on every Expo upgrade.

## Consequences

- The Android APK has no ML Kit, no Google Play services, no Google data transport or Firebase
  classes and no ML Kit model, and camera scanning doesn't depend on Google Play services being
  on the device, which some shop hardware lacks.
- ZXing reads damaged, crumpled, small or poorly lit codes less well than ML Kit, and needs the
  code flatter and better framed. QR codes on a screen and printed barcodes on goods and receipts
  are what the app reads, and suit it; a shop with many worn labels may prefer a keyboard
  scanner, which usually reads them better than a phone camera. On synthetic 720p frames, the
  settings read the app's own pairing QR upright at 3 to 8 pixels a module, and QR, EAN-13 and
  Code 128 codes blurred by a pixel, with noise, turned 4° or slightly tilted. They don't read
  3-pixel QR modules blurred by 2 pixels, or barcodes with no quiet zone. ZXing's `TRY_HARDER`
  read nothing more on those frames and doubled the time spent on a frame with no code, so it is
  off; the global binarizer read two more of the small blurred QR cases at no measurable cost.
  A frame with no code costs about 1 ms for goods and 5 ms for QR on a desktop JVM (both ways up).
  When nothing reads at full resolution, the decoder tries the frame again at half resolution
  (2 × 2 blocks averaged). An emulator's camera showed a large, clean EAN-13 whose bars' edges
  had been resampled into a two-pixel grey step; ZXing sharpens each row before thresholding it,
  which turned the step into false one-pixel bars on every row, and half resolution has no step.
  On a slower, busier machine the pass added about 0.5 ms to a 1280 × 960 frame of goods with no
  code (1.0 to 1.5 ms) and 2 ms for QR (19 to 21 ms), well inside a frame's 33 ms.
- Android and iOS now scan with different code. A change to what the camera reads (a new barcode
  type) is made in `src/pos/camera-scan.ts` and must be supported by both; ZXing reads every type
  expo-camera names.
- The module's CameraX version follows expo-camera's; an Expo upgrade that moves CameraX should
  move it too.
- Checked so far: the JVM tests, and a release build on an Android emulator whose camera showed a
  generated EAN-13, which the register read and added to the order; the camera is let go when
  scanning stops, the screen closes or the app goes to the background. Not yet checked on real
  devices: decoding through a real camera lens, low light, worn labels, tablets in landscape and
  rotating while scanning, Sunmi terminals, and that holding a code in view adds it once on a slow
  device (on the much slower emulator it was sometimes added again).
