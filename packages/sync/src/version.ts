/**
 * The hub API's versions and features (ADR 0019, ADR 0035). Its own module, with
 * no dependencies, so the back office can use it without bundling the protocol's
 * schemas.
 */

/**
 * The API version this release speaks. Bump it only for a change an older side
 * can't understand. A bump for a change to money (ADR 0030) raises
 * `HUB_MIN_API_VERSION` with it; any other bump keeps serving the previous
 * version for at least a release (ADR 0035).
 *
 * 2: the `retail` sales channel, product codes and the outlet's register mode
 * (ADR 0038), and quantities sold by weight or length (ADR 0039). Changes to
 * money, so the minimum went up with it.
 */
export const HUB_API_VERSION = 2;

/**
 * The oldest API version this hub still serves. A hub serves every version from
 * this to `HUB_API_VERSION`. After a bump for a change to money it moves up at
 * once: an older app would total the new events wrongly without knowing. After
 * any other bump it stays one behind for at least a release, so apps from the
 * previous release keep working while shops update (ADR 0035). It is 2 since
 * ADR 0038: an app from before can't read a retail order.
 */
export const HUB_MIN_API_VERSION = 2;

/**
 * What this hub supports beyond the API version, listed in its info as
 * `features` so a newer app can hide what an older hub doesn't have. A release
 * that makes the app call a hub route, or send a request field, that the
 * previous release's hub lacks adds a name here, and the app checks for it
 * first. Names are never renamed or reused. See ADR 0035.
 */
export const HUB_FEATURES = [
  /** QR table ordering (ADR 0028): `/api/guest`, its requests and table codes. */
  "qr-orders",
  /** Integrated payments relayed to the hub's plugins (ADR 0027): `/api/payments`. */
  "integrated-payments",
  /** The customer display (ADR 0041): /api/display/state and display pairing codes. */
  "customer-display",
  /**
   * Stock (ADR 0040): catalog rows may carry products' `trackStock`, `lowStock`, `parentId` and
   * `variantLabel` and outlets' `warnOutOfStock` and `stockRole` other than their defaults. A hub
   * without it refuses them: the app hides those settings.
   */
  "stock",
] as const;

export type HubFeature = (typeof HUB_FEATURES)[number];

/** The versions a hub serves, as its info gives them. */
export type ApiRange = { apiVersion: number; minApiVersion?: number | undefined };

/**
 * Which side must update for a device speaking `version` to use a hub serving
 * `range`: `app` when the hub no longer serves a version that old, `hub` when the
 * version is newer than the hub's, nothing when the hub serves it. A hub that
 * doesn't give its minimum serves its own version only.
 */
export function versionMismatch(version: number, range: ApiRange): "app" | "hub" | undefined {
  if (!Number.isInteger(version) || version < (range.minApiVersion ?? range.apiVersion)) {
    return "app";
  }
  if (version > range.apiVersion) return "hub";
  return undefined;
}

/**
 * The features of `HUB_FEATURES` a hub's info lists. Names this release doesn't
 * know are left out, and a hub that lists none (an older hub) has none of them.
 */
export function hubFeatures(info: { features?: readonly string[] | undefined }): HubFeature[] {
  const listed = new Set(info.features ?? []);
  return HUB_FEATURES.filter((feature) => listed.has(feature));
}
