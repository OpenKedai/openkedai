import { BROWSE_MS, type Browse, locateHub, type NearbyHub, nearbyHubs } from "@openkedai/sync";
import type { PosContext } from "./context";
import { type ClientFactory, defaultClient, type HubConnection, moveConnection } from "./hub";

/** Hubs advertising on this network, for the join screen; empty where browsing isn't built in. */
export async function hubsNearby(browse: Browse | null): Promise<NearbyHub[]> {
  if (!browse) return [];
  return nearbyHubs(await browse(BROWSE_MS).catch(() => []));
}

/**
 * Whether this device looks for its hub on the network when the hub is lost:
 * not for a hub behind HTTPS, which is on the internet or behind a proxy with a
 * fixed name, so it never moves to another LAN address.
 */
export function followsOnNetwork(connection: HubConnection): boolean {
  return connection.url.startsWith("http://");
}

/**
 * Looks for this device's own hub on the network (ADR 0022) and, when it has
 * moved, saves its new address. Returns the connection to use (the same one
 * when the hub hasn't moved), or null when the hub isn't on the network.
 */
export async function findOwnHub(
  ctx: Pick<PosContext, "db" | "tenantId" | "deviceId">,
  connection: HubConnection,
  browse: Browse,
  makeClient: ClientFactory = defaultClient,
): Promise<HubConnection | null> {
  const found = await locateHub({
    device: { ...connection, tenantId: ctx.tenantId, deviceId: ctx.deviceId },
    browse,
    client: makeClient,
  });
  if (!found) return null;
  if (found.url === connection.url) return connection;
  return moveConnection(ctx.db, connection, found);
}
