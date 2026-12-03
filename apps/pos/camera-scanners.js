// Leaves Google's ML Kit out of the Android app (ADR 0043). expo-camera adds ML Kit's document
// scanner and its barcode scanner (with Play services, Google's data transport and a 5 MB native
// model) unless the Gradle properties `expo.camera.document-scanner-enabled` and
// `expo.camera.barcode-scanner-enabled` are `false`, and its config plugin has no option for the
// first, so this plugin writes both into `android/gradle.properties` each time `expo prebuild`
// runs. They are read by expo-camera's own build.gradle, so package.json has expo-camera build
// from source on Android (`expo.autolinking.android.buildFromSource`): the precompiled copy always
// brings ML Kit along. expo-camera's own `barcodeScannerEnabled: false` would also switch off the
// iOS scanner, and its plugin removes the barcode property otherwise, so this plugin is listed
// before expo-camera in app.json: Expo runs the plugins' Gradle changes last to first, and this
// one's then comes after expo-camera's. It also removes the manifest entry expo-camera keeps asking Google Play
// services to download ML Kit's barcode module onto the device.
//
// On Android the app reads QR codes and barcodes with its own camera view (modules/
// openkedai-scanner: CameraX and ZXing) and uses expo-camera only to ask for the camera; iOS keeps
// expo-camera's scanner, which these switches don't touch.
const { AndroidConfig, withAndroidManifest, withGradleProperties } = require("expo/config-plugins");

const SCANNER_PROPERTIES = [
  "expo.camera.document-scanner-enabled",
  "expo.camera.barcode-scanner-enabled",
];

const MLKIT_DEPENDENCIES = "com.google.mlkit.vision.DEPENDENCIES";

/** Sets both scanners' properties to `false` in `gradle.properties`' parsed entries. */
function disableScanners(properties) {
  return SCANNER_PROPERTIES.reduce(
    (result, key) => AndroidConfig.BuildProperties.updateAndroidBuildProperty(result, key, "false"),
    properties,
  );
}

/**
 * Marks ML Kit's module-download entry for removal when the manifests are merged, in the app's
 * parsed AndroidManifest.xml.
 */
function removeMlKitDependencies(manifest) {
  manifest.manifest.$ = {
    ...manifest.manifest.$,
    "xmlns:tools": "http://schemas.android.com/tools",
  };
  const application = manifest.manifest.application?.[0];
  if (!application) return manifest;
  const entries = (application["meta-data"] ?? []).filter(
    (entry) => entry.$?.["android:name"] !== MLKIT_DEPENDENCIES,
  );
  entries.push({ $: { "android:name": MLKIT_DEPENDENCIES, "tools:node": "remove" } });
  application["meta-data"] = entries;
  return manifest;
}

const withCameraScanners = (config) =>
  withAndroidManifest(
    withGradleProperties(config, (mod) => {
      mod.modResults = disableScanners(mod.modResults);
      return mod;
    }),
    (mod) => {
      mod.modResults = removeMlKitDependencies(mod.modResults);
      return mod;
    },
  );

module.exports = withCameraScanners;
module.exports.disableScanners = disableScanners;
module.exports.removeMlKitDependencies = removeMlKitDependencies;
