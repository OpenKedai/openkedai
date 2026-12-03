import { describe, expect, it } from "vitest";
import {
  HUB_API_VERSION,
  HUB_FEATURES,
  HUB_MIN_API_VERSION,
  hubFeatures,
  versionMismatch,
} from "./version";

describe("versionMismatch", () => {
  it("says which side updates for every place a version can sit against a range", () => {
    const range = { apiVersion: 3, minApiVersion: 2 };
    expect(versionMismatch(1, range)).toBe("app");
    expect(versionMismatch(2, range)).toBeUndefined();
    expect(versionMismatch(3, range)).toBeUndefined();
    expect(versionMismatch(4, range)).toBe("hub");
  });

  it("takes a hub without a minimum to serve its own version only", () => {
    expect(versionMismatch(1, { apiVersion: 2 })).toBe("app");
    expect(versionMismatch(2, { apiVersion: 2 })).toBeUndefined();
    expect(versionMismatch(3, { apiVersion: 2 })).toBe("hub");
  });

  it("tells a version that isn't a number to update the app", () => {
    expect(versionMismatch(Number.NaN, { apiVersion: 1 })).toBe("app");
    expect(versionMismatch(1.5, { apiVersion: 2, minApiVersion: 1 })).toBe("app");
  });

  it("speaks API 2 only since the retail channel (ADR 0038)", () => {
    expect(HUB_API_VERSION).toBe(2);
    expect(HUB_MIN_API_VERSION).toBe(2);
    const range = { apiVersion: HUB_API_VERSION, minApiVersion: HUB_MIN_API_VERSION };
    expect(versionMismatch(1, range)).toBe("app");
    expect(versionMismatch(2, { apiVersion: 1, minApiVersion: 1 })).toBe("hub");
  });

  it("serves this release's own version", () => {
    expect(HUB_MIN_API_VERSION).toBeLessThanOrEqual(HUB_API_VERSION);
    const range = { apiVersion: HUB_API_VERSION, minApiVersion: HUB_MIN_API_VERSION };
    expect(versionMismatch(HUB_API_VERSION, range)).toBeUndefined();
  });
});

describe("hubFeatures", () => {
  it("keeps the names this release knows and drops the rest", () => {
    expect(hubFeatures({ features: ["qr-orders", "teleport", "integrated-payments"] })).toEqual([
      "qr-orders",
      "integrated-payments",
    ]);
  });

  it("gives none for a hub that lists none, or an older one without the list", () => {
    expect(hubFeatures({ features: [] })).toEqual([]);
    expect(hubFeatures({})).toEqual([]);
  });

  it("names each feature once, in lowercase words joined by hyphens", () => {
    expect(new Set(HUB_FEATURES).size).toBe(HUB_FEATURES.length);
    for (const feature of HUB_FEATURES) expect(feature).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});
