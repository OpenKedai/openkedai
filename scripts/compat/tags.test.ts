import { describe, expect, it } from "vitest";
import {
  COMPAT_FLOOR,
  checkAgainst,
  compareVersions,
  newestTag,
  parseVersion,
  pickPrevious,
} from "./tags";

const order = (tags: string[]) =>
  [...tags].sort((a, b) => {
    const x = parseVersion(a);
    const y = parseVersion(b);
    if (!x || !y) throw new Error("not a version");
    return compareVersions(x, y);
  });

describe("versions", () => {
  it("orders releases and pre-releases as semver does", () => {
    expect(
      order(["v0.2.0", "v0.1.0", "v0.1.0-rc.10", "v0.1.0-rc.2", "v0.1.0-beta", "v1.0.0", "v0.1.1"]),
    ).toEqual([
      "v0.1.0-beta",
      "v0.1.0-rc.2",
      "v0.1.0-rc.10",
      "v0.1.0",
      "v0.1.1",
      "v0.2.0",
      "v1.0.0",
    ]);
    expect(order(["v1.0.0-rc.1.1", "v1.0.0-rc.1", "v1.0.0-rc"])).toEqual([
      "v1.0.0-rc",
      "v1.0.0-rc.1",
      "v1.0.0-rc.1.1",
    ]);
    expect(order(["v1.0.0-1", "v1.0.0-alpha"])).toEqual(["v1.0.0-1", "v1.0.0-alpha"]);
    expect(order(["v1.0.0-alpha", "v1.0.0-1"])).toEqual(["v1.0.0-1", "v1.0.0-alpha"]);
    const same = parseVersion("v0.1.0-rc.2");
    if (!same) throw new Error("parse");
    expect(compareVersions(same, same)).toBe(0);
  });

  it("reads only v-prefixed versions", () => {
    expect(parseVersion("v0.1.0-rc.1")).toEqual({ major: 0, minor: 1, patch: 0, pre: ["rc", 1] });
    expect(parseVersion("0.1.0")).toBeUndefined();
    expect(parseVersion("v1.2")).toBeUndefined();
    expect(parseVersion("main")).toBeUndefined();
  });

  it("finds a commit's newest release tag", () => {
    expect(newestTag(["v0.1.0-rc.3", "v0.1.0", "latest"])).toBe("v0.1.0");
    expect(newestTag(["latest"])).toBeUndefined();
    expect(newestTag([])).toBeUndefined();
  });
});

describe("picking the previous release", () => {
  const floor = "v0.1.0-rc.2";

  it("keeps the floor in one place, at the first public release", () => {
    expect(COMPAT_FLOOR).toBe("v0.1.0-alpha.1");
  });

  it("skips when the only release is below the floor (rc.1 today)", () => {
    expect(pickPrevious({ tags: ["v0.1.0-rc.1"], floor })).toEqual({
      skip: "skipped: no previous release at or above the floor v0.1.0-rc.2 (newest is v0.1.0-rc.1)",
    });
  });

  it("skips when there is no release at all", () => {
    expect(pickPrevious({ tags: [], floor })).toEqual({
      skip: "skipped: no release before this commit",
    });
    expect(pickPrevious({ tags: ["v0.1.0-rc.2"], current: "v0.1.0-rc.2", floor })).toEqual({
      skip: "skipped: no release before v0.1.0-rc.2",
    });
  });

  it("skips rc.1 when releasing rc.2", () => {
    const tags = ["v0.1.0-rc.1", "v0.1.0-rc.2"];
    expect(pickPrevious({ tags, current: "v0.1.0-rc.2", floor })).toMatchObject({
      skip: expect.stringContaining("no previous release at or above the floor"),
    });
  });

  it("picks the release before this one's tag", () => {
    const tags = ["v0.1.0-rc.1", "v0.1.0-rc.2", "v0.1.0-rc.3", "v0.1.0-rc.10"];
    expect(pickPrevious({ tags, current: "v0.1.0-rc.10", floor })).toEqual({ tag: "v0.1.0-rc.3" });
    expect(pickPrevious({ tags, current: "v0.1.0-rc.3", floor })).toEqual({ tag: "v0.1.0-rc.2" });
    expect(pickPrevious({ tags, current: "v0.1.0", floor })).toEqual({ tag: "v0.1.0-rc.10" });
  });

  it("skips the first public release, which has no release before it", () => {
    // The public repository starts with one commit and the tag v0.1.0-alpha.1, nothing older.
    expect(
      pickPrevious({ tags: ["v0.1.0-alpha.1"], current: "v0.1.0-alpha.1", floor: COMPAT_FLOOR }),
    ).toEqual({ skip: "skipped: no release before v0.1.0-alpha.1" });
  });

  it("checks the next release against the first public one", () => {
    const tags = ["v0.1.0-alpha.1", "v0.1.0-alpha.2"];
    expect(pickPrevious({ tags, current: "v0.1.0-alpha.2", floor: COMPAT_FLOOR })).toEqual({
      tag: "v0.1.0-alpha.1",
    });
    expect(pickPrevious({ tags, current: "v0.1.0-beta.1", floor: COMPAT_FLOOR })).toEqual({
      tag: "v0.1.0-alpha.2",
    });
  });

  it("refuses a release tag that sorts before the floor, rather than skip the test", () => {
    // Nothing at or above the floor can come before such a tag, so it could never be checked.
    expect(() =>
      pickPrevious({ tags: ["v0.1.0-alpha.1"], current: "v0.0.9", floor: COMPAT_FLOOR }),
    ).toThrow("The release tag v0.0.9 sorts before the floor v0.1.0-alpha.1");
    const tags = ["v0.1.0-rc.1", "v0.1.0-rc.2", "v0.1.0-alpha.1"];
    for (const current of ["v0.1.0-alpha.1", "v0.1.0-beta.1", "v0.1.0-rc.1"])
      expect(() => pickPrevious({ tags, current, floor }), current).toThrow(
        `The release tag ${current} sorts before the floor v0.1.0-rc.2`,
      );
  });

  it("picks the newest release for a build from main", () => {
    const tags = ["v0.1.0-rc.2", "v0.1.0", "v0.1.0-rc.3", "not-a-release", "v0.2"];
    expect(pickPrevious({ tags, floor })).toEqual({ tag: "v0.1.0" });
  });

  it("refuses a floor that isn't a version", () => {
    expect(() => pickPrevious({ tags: [], floor: "rc.2" })).toThrow(/isn't a version tag/);
    expect(() => checkAgainst("v0.1.0", "latest")).toThrow(/isn't a version tag/);
  });
});

describe("a release named by hand", () => {
  it("applies the floor to version tags", () => {
    expect(checkAgainst("v0.1.0-rc.1", "v0.1.0-rc.2")).toEqual({
      skip: "skipped: v0.1.0-rc.1 is below the floor v0.1.0-rc.2 (--floor v0.1.0-rc.1 to run it anyway)",
    });
    expect(checkAgainst("v0.1.0-rc.1", "v0.1.0-rc.1")).toEqual({ tag: "v0.1.0-rc.1" });
    expect(checkAgainst("v0.1.0-rc.3", "v0.1.0-rc.2")).toEqual({ tag: "v0.1.0-rc.3" });
  });

  it("takes any other git ref as given", () => {
    expect(checkAgainst("origin/main", "v0.1.0-rc.2")).toEqual({ tag: "origin/main" });
    expect(checkAgainst("HEAD", "v0.1.0-rc.2")).toEqual({ tag: "HEAD" });
  });
});
