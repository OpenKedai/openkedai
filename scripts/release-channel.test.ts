import { describe, expect, it } from "vitest";
import { outputLines, releaseChannel } from "./release-channel.ts";

describe("releaseChannel", () => {
  it("publishes the first alpha, with no other tags, as the latest release", () => {
    expect(releaseChannel("v0.1.0-alpha.1", ["v0.1.0-alpha.1"])).toEqual({
      version: "0.1.0-alpha.1",
      imageTags: ["0.1.0-alpha.1", "latest"],
      prerelease: false,
      latest: true,
      notice: expect.stringContaining("alpha"),
    });
    // The tag list may or may not hold the tag being released.
    expect(releaseChannel("v0.1.0-alpha.1", [])).toEqual(
      releaseChannel("v0.1.0-alpha.1", ["v0.1.0-alpha.1"]),
    );
  });

  it("moves latest to alpha.2 after alpha.1", () => {
    const channel = releaseChannel("v0.1.0-alpha.2", ["v0.1.0-alpha.1", "v0.1.0-alpha.2"]);
    expect(channel.imageTags).toEqual(["0.1.0-alpha.2", "latest"]);
    expect(channel).toMatchObject({ prerelease: false, latest: true });
  });

  it("moves latest to a release candidate after alphas", () => {
    const channel = releaseChannel("v0.1.0-rc.1", ["v0.1.0-alpha.1", "v0.1.0-alpha.2"]);
    expect(channel.imageTags).toEqual(["0.1.0-rc.1", "latest"]);
    expect(channel).toMatchObject({ prerelease: false, latest: true });
    expect(channel.notice).toContain("release candidate");
  });

  it("publishes the first final release with its minor tag and latest, without a notice", () => {
    expect(releaseChannel("v0.1.0", ["v0.1.0-alpha.1", "v0.1.0-rc.1", "v0.1.0"])).toEqual({
      version: "0.1.0",
      imageTags: ["0.1.0", "0.1", "latest"],
      prerelease: false,
      latest: true,
      notice: "",
    });
  });

  it("keeps a pre-release after a final release to its exact tag, as a GitHub pre-release", () => {
    expect(releaseChannel("v0.2.0-alpha.1", ["v0.1.0-alpha.1", "v0.1.0"])).toEqual({
      version: "0.2.0-alpha.1",
      imageTags: ["0.2.0-alpha.1"],
      prerelease: true,
      latest: false,
      notice: "",
    });
    // An older final release counts as much as a newer one.
    expect(releaseChannel("v0.1.0-rc.3", ["v0.1.0-rc.2", "v0.0.9"]).latest).toBe(false);
  });

  it("publishes a patch release like any final release", () => {
    expect(releaseChannel("v0.1.1", ["v0.1.0", "v0.2.0-alpha.1"])).toMatchObject({
      imageTags: ["0.1.1", "0.1", "latest"],
      prerelease: false,
      latest: true,
    });
  });

  it("ignores tags that aren't version tags", () => {
    const tags = ["v1", "v0.1", "vnext", "0.1.0", "release-0.1.0", "v0.1.0+build.1", "docs"];
    expect(releaseChannel("v0.1.0-alpha.2", ["v0.1.0-alpha.1", ...tags]).latest).toBe(true);
  });

  it("doesn't move latest back to an older pre-release published after a newer one", () => {
    const channel = releaseChannel("v0.1.0-alpha.3", ["v0.1.0-beta.1", "v0.1.0-alpha.2"]);
    expect(channel).toMatchObject({
      imageTags: ["0.1.0-alpha.3"],
      prerelease: true,
      latest: false,
    });
  });

  it("refuses a tag that isn't a version", () => {
    expect(() => releaseChannel("main", [])).toThrow(/isn't a version tag/);
  });
});

describe("outputLines", () => {
  it("writes one key=value line per output for GITHUB_OUTPUT", () => {
    expect(outputLines(releaseChannel("v0.2.0-rc.1", ["v0.1.0"]))).toEqual([
      "version=0.2.0-rc.1",
      "image_tags=0.2.0-rc.1",
      "prerelease=true",
      "latest=false",
      "notice=",
    ]);
  });
});
