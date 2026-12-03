import { type SqliteDatabase, setLocalSetting } from "@openkedai/db";
import { type HubFeature, hubFeatures } from "@openkedai/sync";
import type { ClientFactory, HubConnection } from "./hub";

/** Local setting: what the hub said it supports (ADR 0035), as JSON, so it is known offline. */
export const FEATURES_KEY = "hub.features";

/** Saved features, keeping only names this release knows. */
export function readFeatures(saved: string): HubFeature[] {
  try {
    const parsed: unknown = JSON.parse(saved);
    return hubFeatures({ features: Array.isArray(parsed) ? parsed.map(String) : [] });
  } catch {
    return [];
  }
}

export async function saveFeatures(db: SqliteDatabase, features: HubFeature[]): Promise<void> {
  await setLocalSetting(db, FEATURES_KEY, JSON.stringify(features));
}

/**
 * Whether this device's hub supports a feature (ADR 0035). A newer app hides what an
 * older hub doesn't list, and a hub not asked yet supports none.
 */
export function hubHas(connection: HubConnection | null, feature: HubFeature): boolean {
  return connection?.features?.includes(feature) ?? false;
}

/**
 * Asks the hub what it supports now, as after it was updated, and saves it. Returns the
 * connection with the new list when it changed; null when it didn't, when the hub can't be
 * reached, or when another hub answers at that address. Nothing waits for it.
 */
export async function refreshHubFeatures(
  db: SqliteDatabase,
  connection: HubConnection,
  makeClient: ClientFactory,
): Promise<HubConnection | null> {
  let info: Awaited<ReturnType<ReturnType<ClientFactory>["info"]>>;
  try {
    info = await makeClient(connection.url).info();
  } catch {
    return null;
  }
  if (connection.hubId && info.hubId && info.hubId !== connection.hubId) return null;
  const features = hubFeatures(info);
  const known = connection.features;
  if (known && known.length === features.length && known.every((f) => features.includes(f))) {
    return null;
  }
  await saveFeatures(db, features);
  return { ...connection, features };
}

/**
 * A sync status listener that asks the hub what it supports each time the live connection
 * opens (at the start, and again after the hub was away, perhaps for an update), and calls
 * `onChanged` when the list changed.
 */
export function watchHubFeatures(
  db: SqliteDatabase,
  connection: HubConnection,
  makeClient: ClientFactory,
  onChanged: (updated: HubConnection) => void,
): (status: { live: boolean }) => void {
  let wasLive = false;
  return (status) => {
    if (status.live && !wasLive) {
      void refreshHubFeatures(db, connection, makeClient).then((updated) => {
        if (updated) onChanged(updated);
      });
    }
    wasLive = status.live;
  };
}
