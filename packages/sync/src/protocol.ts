import { z } from "zod";
import { catalogRowsSchema } from "./catalog-schema";

export * from "./version";

/** Largest number of events in one push or pull. */
export const MAX_BATCH = 500;

const id = z.string().min(1).max(64);

export const hubInfoSchema = z.object({
  /** The API version the hub speaks (ADR 0035). */
  apiVersion: z.number().int(),
  /** The oldest API version it still serves; absent means `apiVersion` only. */
  minApiVersion: z.number().int().optional(),
  /**
   * What it supports (`HUB_FEATURES`); absent means none. Any string, so a newer
   * hub's names don't make an older app refuse the answer: read it with `hubFeatures`.
   */
  features: z.array(z.string()).optional(),
  serverVersion: z.string(),
  name: z.string(),
  /** Whether any shop uses this hub yet. */
  claimed: z.boolean(),
  /** Made once per hub and also in its mDNS record, so devices follow only their own hub (M8.5). */
  hubId: z.string().optional(),
  /** Where the hub's source code is (AGPL section 13, ADR 0037); absent from older hubs. */
  sourceUrl: z.string().optional(),
});
export type HubInfo = z.infer<typeof hubInfoSchema>;

/** What a device needs to talk to its hub, returned by claiming or pairing. */
export const credentialsSchema = z.object({
  tenantId: id,
  outletId: id,
  deviceId: id,
  deviceCode: z.string().min(1).max(10),
  /** Sent as `Authorization: Bearer <token>`. Only its hash is kept on the hub. */
  deviceToken: z.string().min(32).max(200),
  hubName: z.string(),
  hubId: z.string().optional(),
});
export type Credentials = z.infer<typeof credentialsSchema>;

export const claimRequestSchema = z.strictObject({
  setupCode: z.string().min(1).max(64),
  tenantId: id,
  outletId: id,
  device: z.strictObject({ id, code: z.string().min(1).max(10), name: z.string().min(1).max(100) }),
  catalog: catalogRowsSchema,
});
export type ClaimRequest = z.infer<typeof claimRequestSchema>;

export const pairingCodeSchema = z.object({
  code: z.string(),
  expiresAt: z.string(),
  /** Every address the hub can be reached at, e.g. `http://192.168.1.20:8080`. */
  addresses: z.array(z.string()),
});
export type PairingCode = z.infer<typeof pairingCodeSchema>;

export const pairRequestSchema = z.strictObject({
  code: z.string().min(1).max(20),
  deviceName: z.string().trim().min(1).max(100),
});
export type PairRequest = z.infer<typeof pairRequestSchema>;

/** Pairs a removed device again, keeping its id and so its own sales (ADR 0020). */
export const rejoinRequestSchema = z.strictObject({
  code: z.string().min(1).max(20),
  deviceId: id,
});
export type RejoinRequest = z.infer<typeof rejoinRequestSchema>;

/** Who a device token belongs to: checked before following the hub to a new address. */
export const deviceWhoamiSchema = z.object({
  tenantId: id,
  outletId: id,
  deviceId: id,
  hubName: z.string(),
  hubId: z.string().optional(),
});
export type DeviceWhoami = z.infer<typeof deviceWhoamiSchema>;

/**
 * A device checking that a hub it found on the network is its own (M8.5),
 * before it sends its token there. Needs no token.
 */
export const proveRequestSchema = z.strictObject({
  deviceId: id,
  nonce: z.string().min(16).max(128),
});
export type ProveRequest = z.infer<typeof proveRequestSchema>;

/** `hubProof(hash, nonce)` for each working token of that device; empty if it has none. */
export const proveResultSchema = z.object({
  hubId: z.string(),
  proofs: z.array(z.string()),
});
export type ProveResult = z.infer<typeof proveResultSchema>;

/** A shop's devices, as owners and managers see them. */
export const deviceListSchema = z.object({
  devices: z.array(
    z.object({
      id,
      code: z.string(),
      name: z.string(),
      createdAt: z.string(),
      /** Set when the device's access was removed. */
      removedAt: z.string().nullable(),
      /** Last time the device talked to the hub. */
      lastSeenAt: z.string().nullable(),
      /** A customer display (ADR 0041) or a device; absent from older hubs: a device. */
      kind: z.enum(["device", "display"]).optional(),
      /** For a display, the till it follows. */
      registerId: id.optional(),
    }),
  ),
});
export type DeviceList = z.infer<typeof deviceListSchema>;

/** A one-time code for signing in to the back office for the first time or again (ADR 0020). */
export const signInCodeRequestSchema = z.strictObject({ staffId: id });
export const signInCodeSchema = z.object({
  code: z.string(),
  expiresAt: z.string(),
  /** Where the back office is, e.g. `http://192.168.1.20:8080`. */
  addresses: z.array(z.string()),
});
export type SignInCode = z.infer<typeof signInCodeSchema>;

export const pushRequestSchema = z.strictObject({
  events: z.array(z.unknown()).max(MAX_BATCH),
});

export const pushResultSchema = z.object({
  inserted: z.number().int(),
  duplicates: z.number().int(),
  /** Events the hub refused, with why. They are never retried as they are. */
  rejected: z.array(z.object({ id: z.string(), reason: z.string() })),
  /** The hub's log position after storing them. */
  cursor: z.number().int(),
});
export type PushResult = z.infer<typeof pushResultSchema>;

export const pullResultSchema = z.object({
  events: z.array(z.unknown()),
  cursor: z.number().int(),
  /** More events are waiting after `cursor`. */
  more: z.boolean(),
  /**
   * The id of the hub's log for this shop. A new one means the hub was restored from a backup:
   * the device sends its own events again and reads the log from the start. Older hubs don't
   * send it.
   */
  logId: z.string().optional(),
});
export type PullResult = z.infer<typeof pullResultSchema>;

export const catalogSnapshotSchema = z.object({
  revision: z.number().int(),
  rows: catalogRowsSchema,
});
export type CatalogSnapshot = z.infer<typeof catalogSnapshotSchema>;

export const catalogPushSchema = z.strictObject({ rows: catalogRowsSchema });

export const catalogPushResultSchema = z.object({
  revision: z.number().int(),
  applied: z.number().int(),
  stale: z.array(z.object({ table: z.string(), id: z.string() })),
});
export type CatalogPushResult = z.infer<typeof catalogPushResultSchema>;

/** Messages on the live WebSocket. The device speaks first with its token. */
export const liveClientMessageSchema = z.object({ type: z.literal("hello"), token: z.string() });
export const liveServerMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  /** New events are stored up to `cursor`: pull them. */
  z.object({ type: z.literal("events"), cursor: z.number().int() }),
  /** The catalog changed: fetch the snapshot if your revision is older. */
  z.object({ type: z.literal("catalog"), revision: z.number().int() }),
  /** This device was removed: its token no longer works. */
  z.object({ type: z.literal("removed") }),
  /** QR ordering changed (ADR 0028): a request came in or was decided, or a setting changed. */
  z.object({ type: z.literal("guest") }),
  /**
   * The customer display (ADR 0041). To a till: one of its displays paired, connected or left
   * (send the current state). To a display: its till sent a new state (fetch it).
   */
  z.object({ type: z.literal("display") }),
]);
export type LiveServerMessage = z.infer<typeof liveServerMessageSchema>;
