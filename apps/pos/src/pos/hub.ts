import { checkCompatible, createHubClient, type HubClient, HubError } from "@openkedai/api-client";
import {
  applyCatalogRows,
  type EventStore,
  exportCatalogRows,
  getLocalSetting,
  type SqliteDatabase,
  setLocalSetting,
} from "@openkedai/db";
import {
  type Credentials,
  type HubFeature,
  hubFeatures,
  hubProof,
  newNonce,
  normalizeHubAddress,
  pairingLink,
  parsePairingLink,
  SYNC_KEYS,
  tokenHash,
} from "@openkedai/sync";
import { currentDevice, LOCAL_KEYS, type PosContext } from "./context";
import { FEATURES_KEY, readFeatures, saveFeatures } from "./hub-features";

/** Where this device's hub is, kept in local settings (never synced). */
export const HUB_KEYS = {
  url: "hub.url",
  token: "hub.token",
  name: "hub.name",
  /** The hub's id, to know it again on the network (M8.5). */
  hubId: "hub.id",
  /** What the hub said it supports (ADR 0035). */
  features: FEATURES_KEY,
} as const;

export type HubConnection = {
  url: string;
  token: string;
  name: string;
  hubId?: string;
  /** The hub's features when it was last asked; none until it has been (ADR 0035). */
  features?: HubFeature[];
};

/** Makes a client for a hub address; tests pass a fake. */
export type ClientFactory = (baseUrl: string, token?: string) => HubClient;

/** The screens' language, so the hub's error messages match them. */
let hubLanguage: string | undefined;

export function setHubLanguage(locale: string): void {
  hubLanguage = locale;
}

export const defaultClient: ClientFactory = (baseUrl, token) =>
  createHubClient({ baseUrl, ...(token && { token }), language: () => hubLanguage });

/** This device's hub, or null in single-device mode. */
export async function hubConnection(db: SqliteDatabase): Promise<HubConnection | null> {
  const [url, token, name, hubId, features] = await Promise.all([
    getLocalSetting(db, HUB_KEYS.url),
    getLocalSetting(db, HUB_KEYS.token),
    getLocalSetting(db, HUB_KEYS.name),
    getLocalSetting(db, HUB_KEYS.hubId),
    getLocalSetting(db, HUB_KEYS.features),
  ]);
  if (!url || !token) return null;
  return {
    url,
    token,
    name: name ?? url,
    ...(hubId && { hubId }),
    ...(features && { features: readFeatures(features) }),
  };
}

/** Thrown with a message for people when an address or code can't be used. */
export class HubSetupError extends Error {
  readonly reason:
    | "address"
    | "code"
    | "hasSales"
    | "unreachable"
    | "refused"
    /** The hub no longer serves this app's API version (ADR 0035). */
    | "updateApp"
    /** This app's API version is newer than the hub's. */
    | "updateHub"
    /** Another API version, without saying which side is older. */
    | "version"
    /** The hub at that address doesn't know this device (another hub, or it was removed). */
    | "notThisHub";

  constructor(reason: HubSetupError["reason"], message: string) {
    super(message);
    this.name = "HubSetupError";
    this.reason = reason;
  }
}

/** Checks the hub answers and serves this app's API version; returns the client and its features. */
async function reach(
  address: string,
  makeClient: ClientFactory,
): Promise<{ client: HubClient; features: HubFeature[] }> {
  const url = normalizeHubAddress(address);
  if (!url) throw new HubSetupError("address", "That doesn't look like a hub address");
  const client = makeClient(url);
  try {
    const info = await client.info();
    checkCompatible(info);
    return { client, features: hubFeatures(info) };
  } catch (error) {
    throw explain(error);
  }
}

/**
 * Moves this single-device shop to a hub (ADR 0019): uploads its outlet,
 * catalog, staff and devices with the hub's setup code. Its sales follow
 * through the normal sync once the device is connected.
 */
export async function moveShopToHub(
  ctx: PosContext,
  input: { address: string; setupCode: string },
  makeClient: ClientFactory = defaultClient,
): Promise<HubConnection> {
  const { client, features } = await reach(input.address, makeClient);
  const device = await currentDevice(ctx);
  let credentials: Credentials;
  try {
    credentials = await client.claim({
      setupCode: input.setupCode.trim(),
      tenantId: ctx.tenantId,
      outletId: ctx.outletId,
      device: { id: device.id, code: device.code, name: device.name },
      catalog: await exportCatalogRows(ctx.db, ctx.tenantId),
    });
  } catch (error) {
    throw explain(error);
  }
  return remember(ctx.db, client.baseUrl, credentials, features);
}

/**
 * Joins a hub with a pairing code (or the link in its QR code): this device
 * becomes one of the shop's devices, with the shop's catalog and staff. A device
 * that has sales of its own can't join: its events belong to another shop.
 */
export async function joinHub(
  db: SqliteDatabase,
  events: EventStore,
  input: { address: string; code: string; deviceName: string },
  makeClient: ClientFactory = defaultClient,
): Promise<HubConnection> {
  if ((await events.since(0, 1)).events.length > 0) {
    throw new HubSetupError(
      "hasSales",
      "This device has its own sales, so it can't join another shop",
    );
  }
  const fromLink = parsePairingLink(input.code);
  const addresses = fromLink ? fromLink.addresses : [input.address];
  const code = fromLink ? fromLink.code : input.code;

  let reached: Awaited<ReturnType<typeof reach>> | undefined;
  let lastError: unknown;
  for (const address of addresses) {
    try {
      reached = await reach(address, makeClient);
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!reached) throw lastError ?? new HubSetupError("address", "No hub address given");
  const { client } = reached;

  let credentials: Credentials;
  try {
    credentials = await client.pair({ code, deviceName: input.deviceName.trim() || "POS" });
    // The shop's outlet, staff and this device's own record arrive before the first sign-in.
    const authed = makeClient(client.baseUrl, credentials.deviceToken);
    const snapshot = await authed.catalog();
    await applyCatalogRows(db, snapshot.rows, "device");
    await setLocalSetting(db, SYNC_KEYS.catalogRevision, String(snapshot.revision));
  } catch (error) {
    throw explain(error);
  }
  await setLocalSetting(db, LOCAL_KEYS.tenantId, credentials.tenantId);
  await setLocalSetting(db, LOCAL_KEYS.outletId, credentials.outletId);
  await setLocalSetting(db, LOCAL_KEYS.deviceId, credentials.deviceId);
  return remember(db, client.baseUrl, credentials, reached.features);
}

/** A code another device can join with, and the link its QR code shows. */
export async function createPairing(
  connection: HubConnection,
  makeClient: ClientFactory = defaultClient,
): Promise<{ code: string; link: string; expiresAt: string; addresses: string[] }> {
  try {
    const pairing = await makeClient(connection.url, connection.token).createPairingCode();
    // The address this device uses first: it is known to work.
    const addresses = [connection.url, ...pairing.addresses.filter((a) => a !== connection.url)];
    return { ...pairing, addresses, link: pairingLink(pairing.code, addresses) };
  } catch (error) {
    throw explain(error);
  }
}

/**
 * Follows the hub to a new address (M7): checks that the hub there knows this
 * device's token, as this shop's same device, before switching. Nothing else
 * changes: the token, the outbox and the cursors stay. As when following the
 * hub on its own (ADR 0022), the token is only sent once the hub has proved it
 * already holds it, and has this device's hub id when that is known.
 */
export async function changeHubAddress(
  ctx: Pick<PosContext, "db" | "tenantId" | "deviceId">,
  connection: HubConnection,
  address: string,
  makeClient: ClientFactory = defaultClient,
): Promise<HubConnection> {
  const { client: reached, features } = await reach(address, makeClient);
  try {
    const nonce = newNonce();
    const answer = await reached.prove(ctx.deviceId, nonce);
    const proved = answer.proofs.includes(hubProof(tokenHash(connection.token), nonce));
    if (!proved || (connection.hubId && answer.hubId !== connection.hubId)) {
      throw new HubSetupError("notThisHub", "That hub doesn't hold this device's token");
    }
    const me = await makeClient(reached.baseUrl, connection.token).me();
    if (me.tenantId !== ctx.tenantId || me.deviceId !== ctx.deviceId) {
      throw new HubSetupError("notThisHub", "That hub has this device as another shop's");
    }
    return await moveConnection(ctx.db, connection, {
      url: reached.baseUrl,
      hubName: me.hubName,
      ...(me.hubId && { hubId: me.hubId }),
      features,
    });
  } catch (error) {
    if (error instanceof HubError && error.kind === "unauthorized") {
      throw new HubSetupError("notThisHub", error.message);
    }
    throw explain(error);
  }
}

/**
 * Saves the hub's new address (and name, id and features, when known); the token
 * and cursors stay.
 */
export async function moveConnection(
  db: SqliteDatabase,
  connection: HubConnection,
  to: { url: string; hubName?: string; hubId?: string; features?: HubFeature[] },
): Promise<HubConnection> {
  const name = to.hubName ?? connection.name;
  const hubId = to.hubId ?? connection.hubId;
  const features = to.features ?? connection.features;
  await setLocalSetting(db, HUB_KEYS.url, to.url);
  await setLocalSetting(db, HUB_KEYS.name, name);
  if (hubId) await setLocalSetting(db, HUB_KEYS.hubId, hubId);
  if (to.features) await saveFeatures(db, to.features);
  return {
    ...connection,
    url: to.url,
    name,
    ...(hubId && { hubId }),
    ...(features && { features }),
  };
}

/**
 * Pairs a removed device again with a new pairing code (or its QR link): it
 * keeps its id, so its own sales still waiting to go up are accepted.
 */
export async function rejoinHub(
  ctx: Pick<PosContext, "db" | "deviceId">,
  connection: HubConnection,
  code: string,
  makeClient: ClientFactory = defaultClient,
): Promise<HubConnection> {
  const fromLink = parsePairingLink(code);
  const addresses = [...new Set([connection.url, ...(fromLink?.addresses ?? [])])];
  let lastError: unknown;
  for (const address of addresses) {
    try {
      const { client, features } = await reach(address, makeClient);
      const credentials = await client.rejoin({
        code: fromLink ? fromLink.code : code.trim(),
        deviceId: ctx.deviceId,
      });
      return await remember(ctx.db, client.baseUrl, credentials, features);
    } catch (error) {
      lastError = error instanceof HubSetupError ? error : explain(error);
      // A wrong code is wrong at every address.
      if (lastError instanceof HubSetupError && lastError.reason !== "unreachable") break;
    }
  }
  throw lastError;
}

export type ShopDevice = Awaited<ReturnType<HubClient["devices"]>>["devices"][number];

/** The shop's devices, for owners and managers. */
export async function shopDevices(
  connection: HubConnection,
  makeClient: ClientFactory = defaultClient,
): Promise<ShopDevice[]> {
  try {
    return (await makeClient(connection.url, connection.token).devices()).devices;
  } catch (error) {
    throw explain(error);
  }
}

/** Removes another device of the shop (ADR 0020); returns the list after. */
export async function removeShopDevice(
  connection: HubConnection,
  deviceId: string,
  makeClient: ClientFactory = defaultClient,
): Promise<ShopDevice[]> {
  try {
    return (await makeClient(connection.url, connection.token).removeDevice(deviceId)).devices;
  } catch (error) {
    throw explain(error);
  }
}

/** A one-time code for the signed-in owner or manager to sign in to the back office (ADR 0020). */
export async function backOfficeCode(
  connection: HubConnection,
  staffId: string,
  makeClient: ClientFactory = defaultClient,
): Promise<{ code: string; expiresAt: string; address: string }> {
  try {
    const created = await makeClient(connection.url, connection.token).createSignInCode(staffId);
    // The address this device reaches the hub at is the one most likely to work in a browser nearby.
    return { code: created.code, expiresAt: created.expiresAt, address: connection.url };
  } catch (error) {
    throw explain(error);
  }
}

async function remember(
  db: SqliteDatabase,
  url: string,
  credentials: Credentials,
  features: HubFeature[],
): Promise<HubConnection> {
  await setLocalSetting(db, HUB_KEYS.url, url);
  await setLocalSetting(db, HUB_KEYS.token, credentials.deviceToken);
  await setLocalSetting(db, HUB_KEYS.name, credentials.hubName);
  await saveFeatures(db, features);
  const { hubId } = credentials;
  if (hubId) await setLocalSetting(db, HUB_KEYS.hubId, hubId);
  return {
    url,
    token: credentials.deviceToken,
    name: credentials.hubName,
    ...(hubId && { hubId }),
    features,
  };
}

/** Hub answers become a `HubSetupError`; anything else (a local database error) passes through. */
export function explain(error: unknown): unknown {
  if (!(error instanceof HubError)) return error;
  const reason =
    error.kind === "unreachable"
      ? "unreachable"
      : error.kind === "version"
        ? error.update === "app"
          ? "updateApp"
          : error.update === "hub"
            ? "updateHub"
            : "version"
        : error.kind === "unauthorized"
          ? "code"
          : "refused";
  return new HubSetupError(reason, error.message);
}
