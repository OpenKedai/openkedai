import type { AnyEvent, PosExtras } from "@openkedai/core";
import type { CatalogRows, EventStore, SqliteDatabase } from "@openkedai/db";
import type {
  CatalogPushResult,
  CatalogSnapshot,
  LiveServerMessage,
  PullResult,
  PushResult,
} from "./protocol";

/**
 * The sync engine's public types and the local settings it keeps (ADR 0019), apart from the
 * engine itself so it stays readable. `./engine` exports them too.
 */

/** The hub calls the engine makes; `@openkedai/api-client` provides them. */
export interface HubApi {
  pushEvents(events: readonly AnyEvent[]): Promise<PushResult>;
  pullEvents(after: number, limit: number): Promise<PullResult>;
  catalog(): Promise<CatalogSnapshot>;
  pushCatalog(rows: CatalogRows): Promise<CatalogPushResult>;
  extras(): Promise<PosExtras>;
  live(handlers: { onMessage: (message: LiveServerMessage) => void; onClose: () => void }): {
    close(): void;
  };
}

/** Keys in the device's local settings. */
export const SYNC_KEYS = {
  pushCursor: "sync.push_cursor",
  hubCursor: "sync.hub_cursor",
  hubLogId: "sync.hub_log_id",
  /** Where the hub said its log reached, answering this device's pushes (power cuts: ADR 0023). */
  hubLogEnd: "sync.hub_log_end",
  catalogRevision: "sync.catalog_revision",
  catalogPushedAt: "sync.catalog_pushed_at",
  extras: "sync.extras",
  lastSyncAt: "sync.last_sync_at",
} as const;

/**
 * Local settings the engine keeps for screens, never reset when everything is sent again.
 * `codeConflicts`: ids of barcode rows (`<outletId>:<code>`) this device gave to a product while
 * another device gave the code to another product first, so the hub kept the other (ADR 0038).
 * A JSON array, newest last, kept until the screen clears it (`clearCodeConflicts`).
 */
export const CATALOG_KEYS = { codeConflicts: "catalog.code_conflicts" } as const;

export type SyncState = "idle" | "syncing" | "offline" | "stopped" | "error";

export type SyncStatus = {
  state: SyncState;
  /** Whether the live connection is open, so other devices' changes arrive at once. */
  live: boolean;
  lastSyncAt?: string;
  /** Why the last sync failed, in words for people. */
  error?: string;
  /**
   * Set when syncing stopped for good: `unauthorized` when the hub no longer
   * knows this device (it was removed), `version` when one side needs an update.
   */
  stoppedBy?: "unauthorized" | "version";
  /** Events the hub refused (never retried), with why. */
  rejected: { id: string; reason: string }[];
  /** How long applying the last catalog pull took, and how many products it had (ADR 0038). */
  lastCatalogApply?: { ms: number; products: number } | undefined;
};

/** What changed locally after a sync, so screens can reload. */
export type SyncChange = { events: boolean; catalog: boolean; extras: boolean };

export type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (timer: unknown) => void;
};

export type SyncEngineOptions = {
  db: SqliteDatabase;
  events: EventStore;
  tenantId: string;
  deviceId: string;
  api: HubApi;
  onChange?: (change: SyncChange) => void;
  onStatus?: (status: SyncStatus) => void;
  /** QR orders changed on the hub (ADR 0028), or the live connection opened: ask again. */
  onGuest?: () => void;
  /**
   * One of this till's customer displays paired, connected or left, or the live connection
   * opened (ADR 0041): send the display's state.
   */
  onDisplay?: () => void;
  /** Delay before retry number `failures` (1, 2, …). Default 2 s doubling to 10 s. */
  backoff?: (failures: number) => number;
  now?: () => Date;
  timers?: Timers;
};
