import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { signReleaseBuilds } = require("./release-signing.js") as {
  signReleaseBuilds: (gradle: string) => string;
};

/** The signing part of `android/app/build.gradle` as `expo prebuild` writes it (Expo SDK 58). */
const GENERATED = `    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            def enableShrinkResources = findProperty('android.enableShrinkResourcesInReleaseBuilds') ?: 'false'
            shrinkResources enableShrinkResources.toBoolean()
        }
    }
`;

describe("signing release builds with the upload key", () => {
  it("signs release builds with the key named in the build machine's Gradle properties", () => {
    const gradle = signReleaseBuilds(GENERATED);
    // A release signing config, read from ~/.gradle/gradle.properties, never from the repo.
    expect(gradle).toContain("storeFile file(findProperty('OPENKEDAI_UPLOAD_STORE_FILE'))");
    expect(gradle).toContain("storePassword findProperty('OPENKEDAI_UPLOAD_STORE_PASSWORD')");
    expect(gradle).toContain("keyAlias findProperty('OPENKEDAI_UPLOAD_KEY_ALIAS')");
    expect(gradle).toContain("keyPassword findProperty('OPENKEDAI_UPLOAD_KEY_PASSWORD')");
    expect(gradle).toContain("signingConfig signingConfigs.release");
    // Debug builds keep the debug key.
    const debug = gradle.slice(
      gradle.indexOf("buildTypes {"),
      gradle.indexOf("release {", gradle.indexOf("buildTypes {")),
    );
    expect(debug).toContain("signingConfig signingConfigs.debug");
  });

  it("falls back to the debug key without the upload key, and says so in the build log", () => {
    const release = signReleaseBuilds(GENERATED).split("buildTypes {")[1] ?? "";
    expect(release).toContain("logger.warn(");
    expect(release).toContain("signed with the debug key");
  });

  it("changes nothing when run twice, and fails loudly if Expo's template changes", () => {
    const once = signReleaseBuilds(GENERATED);
    expect(signReleaseBuilds(once)).toBe(once);
    expect(() => signReleaseBuilds("android {\n}\n")).toThrow(/release signing/);
  });
});
