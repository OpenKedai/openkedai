// Leaves Google's ML Kit document scanner out of the Android app. expo-camera adds it unless the
// Gradle property `expo.camera.document-scanner-enabled` is `false`, and its config plugin has no
// option for that, so this plugin writes the property into `android/gradle.properties` each time
// `expo prebuild` runs. The property is read by expo-camera's own build.gradle, so package.json
// has expo-camera build from source on Android (`expo.autolinking.android.buildFromSource`): the
// precompiled copy always brings the document scanner along. The app never scans documents; it
// only reads QR codes and product barcodes in the camera view, which the barcode scanner (left
// on) does.
const { AndroidConfig, withGradleProperties } = require("expo/config-plugins");

const DOCUMENT_SCANNER = "expo.camera.document-scanner-enabled";

/** Sets the document scanner's property to `false` in `gradle.properties`' parsed entries. */
function disableDocumentScanner(properties) {
  return AndroidConfig.BuildProperties.updateAndroidBuildProperty(
    properties,
    DOCUMENT_SCANNER,
    "false",
  );
}

const withCameraScanners = (config) =>
  withGradleProperties(config, (mod) => {
    mod.modResults = disableDocumentScanner(mod.modResults);
    return mod;
  });

module.exports = withCameraScanners;
module.exports.disableDocumentScanner = disableDocumentScanner;
