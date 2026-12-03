import { describe, expect, it } from "vitest";
import { releaseVersion } from "./release-version.js";

const code = (tag: string) => releaseVersion(tag).versionCode;

// The rule: major × 1,000,000 + minor × 10,000 + patch × 100
// + the stage, where alpha.N is N (1-29), beta.N is 30 + N (1-29), rc.N is 60 + N (1-38) and a
// final release is 99, so every build's code is higher than the one before.
describe("releaseVersion", () => {
  it("numbers an alpha from its number", () => {
    expect(releaseVersion("0.2.0-alpha.1")).toEqual({
      version: "0.2.0-alpha.1",
      versionCode: 20001,
    });
    expect(code("0.1.0-alpha.1")).toBe(10001);
    expect(code("0.1.0-alpha.29")).toBe(10029);
  });

  it("numbers a beta after the alphas", () => {
    expect(releaseVersion("0.2.0-beta.1")).toEqual({ version: "0.2.0-beta.1", versionCode: 20031 });
    expect(code("0.2.0-beta.29")).toBe(20059);
  });

  it("numbers a release candidate after the betas", () => {
    expect(releaseVersion("0.1.0-rc.1")).toEqual({ version: "0.1.0-rc.1", versionCode: 10061 });
    expect(code("0.1.0-rc.12")).toBe(10072);
    expect(code("0.1.0-rc.38")).toBe(10098);
    expect(code("1.2.3-rc.4")).toBe(1_020_364);
  });

  it("gives a final release 99, after all its pre-releases", () => {
    expect(releaseVersion("0.1.0")).toEqual({ version: "0.1.0", versionCode: 10099 });
    expect(code("0.1.1-alpha.1")).toBeGreaterThan(code("0.1.0"));
  });

  it("keeps codes rising in release order: alpha, beta, rc, final", () => {
    const order = [
      "0.1.0-alpha.1",
      "0.1.0-alpha.29",
      "0.1.0-beta.1",
      "0.1.0-beta.29",
      "0.1.0-rc.1",
      "0.1.0-rc.38",
      "0.1.0",
      "0.1.1-alpha.1",
      "0.2.0-alpha.1",
      "0.2.0-beta.1",
      "0.2.0-rc.1",
      "0.2.0",
      "1.0.0-alpha.1",
    ];
    for (let n = 1; n < order.length; n++)
      expect(code(order[n] as string), order[n]).toBeGreaterThan(code(order[n - 1] as string));
  });

  it("stays above the codes the two rc builds were given under the old rule", () => {
    // 0.1.0-rc.1 and rc.2 shipped as 10001 and 10002 (debug-signed test builds). Any later
    // release, 0.2.0-alpha.1 included, must install over them as an update.
    expect(code("0.2.0-alpha.1")).toBeGreaterThan(10002);
    expect(code("0.1.0-rc.3")).toBeGreaterThan(10002);
  });

  it("takes the tag as it is pushed", () => {
    expect(releaseVersion("v0.2.0-alpha.1")).toEqual({
      version: "0.2.0-alpha.1",
      versionCode: 20001,
    });
  });

  it("refuses what the rule can't number", () => {
    for (const bad of [
      "",
      "0.1",
      "0.1.0-alpha",
      "0.1.0-alpha.0",
      "0.1.0-alpha.30",
      "0.1.0-beta.0",
      "0.1.0-beta.30",
      "0.1.0-rc.0",
      "0.1.0-rc.39",
      "0.1.0-preview.1",
      "0.1.0-Alpha.1",
      "0.100.0",
      "0.1.100",
    ])
      expect(() => releaseVersion(bad), bad).toThrow(/OPENKEDAI_VERSION/);
  });
});
