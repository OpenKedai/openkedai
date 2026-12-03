# Expo native modules

Native code for the POS app lives here as [Expo modules](https://docs.expo.dev/modules/overview/):
printer drivers (network ESC/POS, Sunmi built-in printers) and hub discovery (mDNS).

Never hand-edit the generated `ios/` or `android/` folders; they are rebuilt by `expo prebuild`.
