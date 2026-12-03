/**
 * What a release tag publishes (ADR 0023): its image tags, and whether its GitHub release is a
 * pre-release or becomes the latest. `release.yml` runs it in the publish job:
 *
 *   node scripts/release-channel.ts v0.1.0-alpha.1   # writes to $GITHUB_OUTPUT, or prints
 *
 * - A final release (v0.1.0) gets its version, its minor tag (0.1) and `latest`.
 * - While the repository has no final release, the newest pre-release is what people install:
 *   it gets its version and `latest` (never the minor tag), and its GitHub release is a normal
 *   release, so `releases/latest/download/` finds it. Its notes open with `notice`.
 * - Once any final release exists, a pre-release gets only its exact version and is a GitHub
 *   pre-release.
 *
 * Tags that aren't versions (`v1`, `docs`) are ignored.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { compareVersions, parseVersion } from "./compat/tags.ts";

export type Channel = {
  /** The version without its `v`, as the image and the server report it. */
  version: string;
  /** Image tags to publish, without the image's name. */
  imageTags: string[];
  /** Mark the GitHub release as a pre-release. */
  prerelease: boolean;
  /** Make the GitHub release the repository's latest. */
  latest: boolean;
  /** A first line for the release notes, or "" when none is needed. */
  notice: string;
};

export function releaseChannel(tag: string, tags: readonly string[]): Channel {
  const current = parseVersion(tag);
  if (!current) throw new Error(`${tag} isn't a version tag like v0.1.0 or v0.1.0-alpha.1`);
  const version = tag.trim().slice(1);
  if (current.pre.length === 0) {
    const minor = `${current.major}.${current.minor}`;
    return {
      version,
      imageTags: [version, minor, "latest"],
      prerelease: false,
      latest: true,
      notice: "",
    };
  }
  const others = tags.flatMap((other) => {
    const parsed = parseVersion(other);
    return parsed && other.trim() !== tag.trim() ? [parsed] : [];
  });
  const finalExists = others.some((other) => other.pre.length === 0);
  const newest = others.every((other) => compareVersions(other, current) < 0);
  if (finalExists || !newest) {
    return { version, imageTags: [version], prerelease: true, latest: false, notice: "" };
  }
  return {
    version,
    imageTags: [version, "latest"],
    prerelease: false,
    latest: true,
    notice: `**This is ${kind(current.pre[0])} (${version}), pre-release software.** It is published as the latest release because OpenKedai has no final release yet. Expect rough edges, and keep backups.`,
  };
}

function kind(label: string | number | undefined): string {
  if (label === "alpha") return "an alpha";
  if (label === "beta") return "a beta";
  if (label === "rc") return "a release candidate";
  return "a pre-release";
}

/** The channel as `key=value` lines for `$GITHUB_OUTPUT` (`image_tags` space-separated). */
export function outputLines(channel: Channel): string[] {
  return [
    `version=${channel.version}`,
    `image_tags=${channel.imageTags.join(" ")}`,
    `prerelease=${channel.prerelease}`,
    `latest=${channel.latest}`,
    `notice=${channel.notice}`,
  ];
}

if (import.meta.main) {
  const tag = process.argv[2];
  if (!tag) {
    console.error("Usage: node scripts/release-channel.ts <tag>");
    process.exit(2);
  }
  const tags = execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  const text = `${outputLines(releaseChannel(tag, tags)).join("\n")}\n`;
  process.stdout.write(text);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, text);
}
