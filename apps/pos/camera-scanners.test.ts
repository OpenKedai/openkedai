import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

type Property =
  | { type: "property"; key: string; value: string }
  | { type: "comment"; value: string };

type MetaData = { $: Record<string, string> };
type Manifest = {
  manifest: { $: Record<string, string>; application?: { "meta-data"?: MetaData[] }[] };
};

const require = createRequire(import.meta.url);
const { disableScanners, removeMlKitDependencies } = require("./camera-scanners.js") as {
  disableScanners: (properties: Property[]) => Property[];
  removeMlKitDependencies: (manifest: Manifest) => Manifest;
};

const DOCUMENT = "expo.camera.document-scanner-enabled";
const BARCODE = "expo.camera.barcode-scanner-enabled";
const MLKIT = "com.google.mlkit.vision.DEPENDENCIES";

describe("disableScanners", () => {
  it("adds both properties set to false", () => {
    const properties: Property[] = [{ type: "property", key: "hermesEnabled", value: "true" }];
    const result = disableScanners(properties);
    expect(result).toContainEqual({ type: "property", key: DOCUMENT, value: "false" });
    expect(result).toContainEqual({ type: "property", key: BARCODE, value: "false" });
    expect(result).toContainEqual({ type: "property", key: "hermesEnabled", value: "true" });
  });

  it("turns an existing true into false without adding a second line", () => {
    const result = disableScanners([
      { type: "property", key: DOCUMENT, value: "true" },
      { type: "property", key: BARCODE, value: "true" },
    ]);
    for (const key of [DOCUMENT, BARCODE]) {
      expect(result.filter((p) => p.type === "property" && p.key === key)).toEqual([
        { type: "property", key, value: "false" },
      ]);
    }
  });
});

describe("removeMlKitDependencies", () => {
  it("marks ML Kit's download entry for removal and declares the tools namespace", () => {
    const result = removeMlKitDependencies({
      manifest: {
        $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
        application: [{ "meta-data": [{ $: { "android:name": "other", "android:value": "1" } }] }],
      },
    });
    expect(result.manifest.$["xmlns:tools"]).toBe("http://schemas.android.com/tools");
    expect(result.manifest.$["xmlns:android"]).toBe("http://schemas.android.com/apk/res/android");
    expect(result.manifest.application?.[0]?.["meta-data"]).toEqual([
      { $: { "android:name": "other", "android:value": "1" } },
      { $: { "android:name": MLKIT, "tools:node": "remove" } },
    ]);
  });

  it("doesn't add the entry twice when prebuild runs again", () => {
    const manifest: Manifest = { manifest: { $: {}, application: [{}] } };
    const twice = removeMlKitDependencies(removeMlKitDependencies(manifest));
    expect(twice.manifest.application?.[0]?.["meta-data"]).toEqual([
      { $: { "android:name": MLKIT, "tools:node": "remove" } },
    ]);
  });
});

describe("app.json", () => {
  it("lists this plugin before expo-camera, whose own plugin would drop the barcode property", () => {
    const app = JSON.parse(readFileSync(new URL("./app.json", import.meta.url), "utf8")) as {
      expo: { plugins: (string | [string, unknown])[] };
    };
    const names = app.expo.plugins.map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
    expect(names.indexOf("./camera-scanners.js")).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("./camera-scanners.js")).toBeLessThan(names.indexOf("expo-camera"));
  });

  it("leaves expo-camera's barcode scanner on for iOS", () => {
    const app = JSON.parse(readFileSync(new URL("./app.json", import.meta.url), "utf8")) as {
      expo: { plugins: (string | [string, Record<string, unknown>])[] };
    };
    const camera = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === "expo-camera");
    expect(Array.isArray(camera) && camera[1].barcodeScannerEnabled).not.toBe(false);
  });
});
