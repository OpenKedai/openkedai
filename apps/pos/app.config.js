// Extends app.json. A developer can build onto their own iPhone or iPad without
// claiming the project's real App ID (App IDs are unique across Apple accounts):
//
//   OPENKEDAI_IOS_BUNDLE_ID=com.openkedai.pos.dev.yourname npx expo run:ios --device
//
// OPENKEDAI_ANDROID_PACKAGE does the same for Android.
//
// A release build takes its version from the tag, never from a hand edit:
//
//   OPENKEDAI_VERSION=0.1.0-rc.1 npx expo prebuild --platform android --clean
//
// sets the app's version and its build number (Android's versionCode, iOS's buildNumber) by the
// rule in release-version.js.
const { releaseVersion } = require("./release-version.js");

module.exports = ({ config }) => {
  const iosBundleId = process.env.OPENKEDAI_IOS_BUNDLE_ID;
  const androidPackage = process.env.OPENKEDAI_ANDROID_PACKAGE;
  const release = process.env.OPENKEDAI_VERSION
    ? releaseVersion(process.env.OPENKEDAI_VERSION)
    : undefined;
  return {
    ...config,
    ...(release && { version: release.version }),
    ios: {
      ...config.ios,
      ...(iosBundleId && { bundleIdentifier: iosBundleId }),
      ...(release && { buildNumber: String(release.versionCode) }),
    },
    android: {
      ...config.android,
      ...(androidPackage && { package: androidPackage }),
      ...(release && { versionCode: release.versionCode }),
    },
  };
};
