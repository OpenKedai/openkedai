import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { DeviceWhoami, HubInfo, ProveResult } from "./protocol";
import { HUB_API_VERSION, versionMismatch } from "./version";

/**
 * Finding the hub on the shop's network (M8.5, ADR 0022). The hub advertises
 * `_openkedai._tcp` over mDNS with its API version and hub id in the TXT
 * record; a paired device that loses its hub looks for that id, checks the hub
 * there really knows its token, and follows it to the new address.
 */
export const HUB_SERVICE = { type: "openkedai", protocol: "tcp" } as const;

/** The DNS-SD name native browsers take: `_openkedai._tcp`. */
export const HUB_SERVICE_TYPE = `_${HUB_SERVICE.type}._${HUB_SERVICE.protocol}`;

/** Keys in the hub's TXT record. */
export const HUB_TXT = { api: "api", id: "id" } as const;

/** One mDNS service as a browser reports it. */
export type FoundService = {
  /** The service's instance name: the hub's name. */
  name: string;
  /** The addresses its host name resolved to. */
  addresses: string[];
  port: number;
  txt: Record<string, string>;
};

/** A hub seen on the network, with the base URLs it can be reached at. */
export type NearbyHub = {
  name: string;
  urls: string[];
  hubId?: string;
  apiVersion?: number;
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * The hubs among browsed services, one per hub (a hub seen twice, e.g. over
 * Wi-Fi and Ethernet, is merged). Only IPv4 addresses are used, like the
 * addresses the hub itself hands out; link-local ones (169.254.x.x) are skipped.
 */
export function nearbyHubs(services: readonly FoundService[]): NearbyHub[] {
  const hubs = new Map<string, NearbyHub>();
  for (const service of services) {
    const urls = service.addresses
      .filter((address) => IPV4.test(address) && !address.startsWith("169.254."))
      .map((address) => `http://${address}:${service.port}`);
    if (urls.length === 0 || service.port <= 0) continue;
    const hubId = service.txt[HUB_TXT.id] || undefined;
    const api = Number(service.txt[HUB_TXT.api]);
    const key = hubId ?? `${service.name}:${service.port}`;
    const known = hubs.get(key);
    if (known) {
      known.urls = [...new Set([...known.urls, ...urls])];
      continue;
    }
    hubs.set(key, {
      name: service.name,
      urls,
      ...(hubId && { hubId }),
      ...(Number.isInteger(api) && api > 0 && { apiVersion: api }),
    });
  }
  return [...hubs.values()];
}

/** How the hub stores a device token: SHA-256, hex. */
export function tokenHash(token: string): string {
  return bytesToHex(sha256(utf8ToBytes(token)));
}

/**
 * The hub's answer to a device's challenge: an HMAC of the device's nonce keyed
 * with the hash of its token. Only a hub that holds the token's hash can make
 * it, so a device can check a hub found on the network is its own before it
 * sends the token there.
 */
export function hubProof(storedTokenHash: string, nonce: string): string {
  return bytesToHex(hmac(sha256, utf8ToBytes(storedTokenHash), utf8ToBytes(nonce)));
}

/** A fresh challenge for `hubProof` (128 bits, hex). */
export function newNonce(): string {
  return bytesToHex(randomBytes(16));
}

/** Looks around the network for `timeoutMs` and reports the services found. */
export type Browse = (timeoutMs: number) => Promise<FoundService[]>;

/** How long one look around the network lasts. */
export const BROWSE_MS = 4000;

/** The hub calls finding a hub needs; `@openkedai/api-client` provides them. */
export type DiscoveryClient = {
  info(): Promise<HubInfo>;
  prove(deviceId: string, nonce: string): Promise<ProveResult>;
  me(): Promise<DeviceWhoami>;
};

/** Where a device's hub is now. */
export type HubLocation = { url: string; hubName?: string; hubId?: string };

/**
 * Looks for a paired device's own hub on the network (ADR 0022). It considers
 * hubs advertising the device's hub id (any hub with an id, for a device paired
 * before hubs had one). A hub must prove it holds the device's token before the
 * token is sent to it, and must then know the token as this shop's same device.
 * Returns where the hub is now (its old `url` when it hasn't moved), or null
 * when it isn't on the network.
 */
export async function locateHub(options: {
  device: { url: string; token: string; hubId?: string; tenantId: string; deviceId: string };
  browse: Browse;
  client: (url: string, token?: string) => DiscoveryClient;
}): Promise<HubLocation | null> {
  const { device, client } = options;
  const hubs = nearbyHubs(await options.browse(BROWSE_MS)).filter((hub) =>
    device.hubId ? hub.hubId === device.hubId : hub.hubId !== undefined,
  );
  for (const hub of hubs) {
    // Still where it was: the sync engine's next try will reach it.
    if (hub.urls.includes(device.url)) return { url: device.url };
    for (const url of hub.urls) {
      try {
        const anyone = client(url);
        // A hub that doesn't serve this app's API version can't be followed.
        if (versionMismatch(HUB_API_VERSION, await anyone.info())) break;
        const nonce = newNonce();
        const answer = await anyone.prove(device.deviceId, nonce);
        const proved = answer.proofs.includes(hubProof(tokenHash(device.token), nonce));
        if (!proved || (device.hubId && answer.hubId !== device.hubId)) break;
        const me = await client(url, device.token).me();
        if (me.tenantId !== device.tenantId || me.deviceId !== device.deviceId) break;
        return { url, hubName: me.hubName, hubId: me.hubId ?? answer.hubId };
      } catch {
        // Not reachable at this address: try the next.
      }
    }
  }
  return null;
}
