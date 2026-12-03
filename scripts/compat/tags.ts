/**
 * Which release the compatibility test (`pnpm compat`, ADR 0036) runs against: the newest
 * `v*` tag before this one, as long as it is at or above the floor.
 */

/**
 * The oldest release the test checks against: `v0.1.0-alpha.1`, the first public release
 * (2026-12-03). The public repository starts from one commit with no earlier tags, so nothing
 * older exists to check out, and the alpha's own release passes as "skipped". The rc builds
 * before it, and the API 1 → 2 break with rc.2 (ADR 0038), predate the public repository.
 * Raise it only with the human.
 */
export const COMPAT_FLOOR = "v0.1.0-alpha.1";

type Version = { major: number; minor: number; patch: number; pre: (string | number)[] };

/** `v1.2.3` or `v1.2.3-rc.4` (semver without build metadata), or undefined. */
export function parseVersion(tag: string): Version | undefined {
  const match = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(tag.trim());
  if (!match) return undefined;
  const pre = match[4]
    ? match[4].split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part))
    : [];
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre };
}

/** Semver precedence: negative when `a` comes before `b`. Both must parse. */
export function compareVersions(a: Version, b: Version): number {
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] - b[key];
  }
  // A pre-release comes before its release (0.1.0-rc.9 < 0.1.0).
  if (a.pre.length === 0 || b.pre.length === 0) return b.pre.length - a.pre.length;
  for (let n = 0; n < Math.max(a.pre.length, b.pre.length); n++) {
    const x = a.pre[n];
    const y = b.pre[n];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    if (typeof x === "number") return -1; // numbers before words
    if (typeof y === "number") return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** The newest version tag of a list (a commit can carry more than one), or undefined. */
export function newestTag(tags: readonly string[]): string | undefined {
  return tags
    .map((tag) => ({ tag, version: parseVersion(tag) }))
    .filter((r): r is { tag: string; version: Version } => r.version !== undefined)
    .sort((a, b) => compareVersions(b.version, a.version))[0]?.tag;
}

export type Choice = { tag: string } | { skip: string };

/**
 * The release to test against, from the `v*` tags in this commit's history.
 *
 * - `current`: this commit's own release tag, if it has one; only tags before it count.
 *   Without it (a build from `main`), the newest tag counts.
 * - `floor`: tags before it are never picked. A `current` tag before it is an error: such a
 *   release (say v0.1.0-alpha.1, after v0.1.0-rc.2) would never be checked.
 */
export function pickPrevious(options: {
  tags: readonly string[];
  current?: string;
  floor: string;
}): Choice {
  const floor = parseVersion(options.floor);
  if (!floor) throw new Error(`The floor ${options.floor} isn't a version tag like v0.1.0-rc.2`);
  const current = options.current ? parseVersion(options.current) : undefined;
  if (current && compareVersions(current, floor) < 0) {
    // Nothing at or above the floor can come before it, so the test would only ever skip.
    throw new Error(
      `The release tag ${options.current} sorts before the floor ${options.floor}: tag the release with a later version (semver order: alpha < beta < rc < final)`,
    );
  }
  const newest = newestTag(
    options.tags.filter((tag) => {
      const version = parseVersion(tag);
      return version && (!current || compareVersions(version, current) < 0);
    }),
  );
  if (!newest) {
    return { skip: `skipped: no release before ${options.current ?? "this commit"}` };
  }
  if (compareVersions(parseVersion(newest) as Version, floor) < 0) {
    return {
      skip: `skipped: no previous release at or above the floor ${options.floor} (newest is ${newest})`,
    };
  }
  return { tag: newest };
}

/**
 * Checks a release named with `--against`: a version tag must be at or above the floor. Any
 * other git ref (a branch, a commit) is taken as given, for trying the test out.
 */
export function checkAgainst(ref: string, floor: string): Choice {
  const version = parseVersion(ref);
  const min = parseVersion(floor);
  if (!min) throw new Error(`The floor ${floor} isn't a version tag like v0.1.0-rc.2`);
  if (version && compareVersions(version, min) < 0) {
    return {
      skip: `skipped: ${ref} is below the floor ${floor} (--floor ${ref} to run it anyway)`,
    };
  }
  return { tag: ref };
}
