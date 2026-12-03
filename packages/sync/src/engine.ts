import type { PosExtras } from "@openkedai/core";
import {
  applyCatalogRows,
  exportCatalogRows,
  getBarcodeRows,
  getLocalSetting,
  setLocalSetting,
} from "@openkedai/db";
import { posExtrasSchema, readEvent } from "@openkedai/events";
import {
  CATALOG_KEYS,
  SYNC_KEYS,
  type SyncChange,
  type SyncEngineOptions,
  type SyncStatus,
  type Timers,
} from "./engine-types";
import { type LiveServerMessage, MAX_BATCH } from "./protocol";

export * from "./engine-types";

declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

// A hub that comes back is found within 10 s, as kitchen screens find it; a failed request on
// the shop's own network costs next to nothing.
const defaultBackoff = (failures: number) => Math.min(2000 * 2 ** (failures - 1), 10_000);

/**
 * Keeps a paired device in step with its hub (ADR 0019): pushes the device's own
 * events and catalog changes, then pulls everyone's. Runs in the background and
 * never blocks a sale: when the hub is unreachable it waits and retries, and
 * the outbox simply grows.
 */
export class SyncEngine {
  private readonly options: SyncEngineOptions & { timers: Timers; now: () => Date };
  private status_: SyncStatus = { state: "idle", live: false, rejected: [] };
  private running: Promise<void> | undefined;
  private again = false;
  private catalogWanted = true;
  /** Plugin POS items: fetched on start and on every (re)connection, since plugins load
   * when the hub starts and a restart doesn't change the catalog. */
  private extrasWanted = true;
  private failures = 0;
  private retryTimer: unknown;
  /** Barcode rows the hub refused at the last push, with the product this device gave them. */
  private readonly codeChecks = new Map<string, string>();
  private liveConnection: { close(): void } | undefined;
  private liveRetries = 0;
  private liveTimer: unknown;
  private stopped = true;

  constructor(options: SyncEngineOptions) {
    this.options = {
      now: () => new Date(),
      timers: {
        setTimeout: (run, ms) => setTimeout(run, ms),
        clearTimeout: (timer) => clearTimeout(timer),
      },
      ...options,
    };
  }

  status(): SyncStatus {
    return this.status_;
  }

  /** Opens the live connection and syncs. */
  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.setStatus({ state: "idle", stoppedBy: undefined, error: undefined });
    this.connectLive();
    this.kick();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.options.timers.clearTimeout(this.retryTimer);
    this.options.timers.clearTimeout(this.liveTimer);
    this.retryTimer = undefined;
    this.liveConnection?.close();
    this.liveConnection = undefined;
    await this.settled();
    this.setStatus({ state: "stopped", live: false });
  }

  /** Something changed (a local sale, a hub notice): sync soon. Cheap to call often. */
  kick(): void {
    if (this.stopped || this.retryTimer !== undefined) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.loop().finally(() => {
      this.running = undefined;
    });
  }

  /**
   * Syncs now even while waiting to retry: for a sign the hub is back (found on the network
   * at its address), or someone asking (Sync now). `kick()` waits out the backoff instead.
   */
  retryNow(): void {
    if (this.stopped) return;
    if (this.retryTimer !== undefined) {
      this.options.timers.clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    this.kick();
  }

  /** Resolves when no sync is running (or waiting to run straight after). */
  async settled(): Promise<void> {
    while (this.running) await this.running;
  }

  /** Events this device wrote that the hub doesn't have yet. */
  async pendingCount(): Promise<number> {
    const { events, db, deviceId } = this.options;
    let cursor = Number((await getLocalSetting(db, SYNC_KEYS.pushCursor)) ?? 0);
    let count = 0;
    for (;;) {
      const page = await events.since(cursor, MAX_BATCH);
      if (page.events.length === 0) return count;
      count += page.events.filter((event) => event.deviceId === deviceId).length;
      cursor = page.cursor;
    }
  }

  /**
   * Ids of barcode rows (`<outletId>:<code>`) this device gave to a product that another device
   * gave to another product first (ADR 0038), until cleared.
   */
  async codeConflicts(): Promise<string[]> {
    const stored = await getLocalSetting(this.options.db, CATALOG_KEYS.codeConflicts);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  }

  /** Forgets the code conflicts, once the screen has shown them. */
  async clearCodeConflicts(): Promise<void> {
    await setLocalSetting(this.options.db, CATALOG_KEYS.codeConflicts, "[]");
  }

  /** Adds the codes the hub kept on another product to the conflicts the screen shows. */
  private async noteCodeConflicts(): Promise<void> {
    if (this.codeChecks.size === 0) return;
    const checks = new Map(this.codeChecks);
    this.codeChecks.clear();
    const rows = await getBarcodeRows(this.options.db, [...checks.keys()]);
    const lost = rows
      .filter((row) => row.archivedAt === null && row.productId !== checks.get(row.id))
      .map((row) => row.id);
    if (lost.length === 0) return;
    const known = await this.codeConflicts();
    const next = [...known.filter((id) => !lost.includes(id)), ...lost].slice(-50);
    await setLocalSetting(this.options.db, CATALOG_KEYS.codeConflicts, JSON.stringify(next));
  }

  /** The POS items the hub's plugins contribute, as last fetched. */
  async extras(): Promise<PosExtras | undefined> {
    const stored = await getLocalSetting(this.options.db, SYNC_KEYS.extras);
    if (!stored) return undefined;
    const parsed = posExtrasSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : undefined;
  }

  private async loop(): Promise<void> {
    do {
      this.again = false;
      this.setStatus({ state: "syncing" });
      try {
        const change = await this.syncOnce();
        this.failures = 0;
        const lastSyncAt = this.options.now().toISOString();
        await setLocalSetting(this.options.db, SYNC_KEYS.lastSyncAt, lastSyncAt);
        this.setStatus({ state: "idle", lastSyncAt, error: undefined });
        if (change.events || change.catalog || change.extras) this.options.onChange?.(change);
      } catch (error) {
        this.fail(error);
        return;
      }
    } while (this.again && !this.stopped);
  }

  private async syncOnce(): Promise<SyncChange> {
    await this.pushEvents();
    const revision = await this.pushCatalog();
    const catalog = await this.pullCatalog(revision);
    await this.noteCodeConflicts();
    const events = await this.pullEvents();
    const extras = catalog || this.extrasWanted ? await this.pullExtras() : false;
    return { events, catalog, extras };
  }

  /** Sends this device's own events after the push cursor, a batch at a time. */
  private async pushEvents(): Promise<void> {
    const { db, events, api, deviceId } = this.options;
    let cursor = Number((await getLocalSetting(db, SYNC_KEYS.pushCursor)) ?? 0);
    for (;;) {
      const page = await events.since(cursor, MAX_BATCH);
      if (page.events.length === 0) return;
      const own = page.events.filter((event) => event.deviceId === deviceId);
      if (own.length > 0) {
        const result = await api.pushEvents(own);
        // Kept before the push cursor moves on: if the hub's log is later shorter than this
        // (a power cut straight after it answered), these events are sent again.
        await this.noteLogEnd(result.cursor);
        if (result.rejected.length > 0) {
          this.setStatus({ rejected: [...this.status_.rejected, ...result.rejected].slice(-20) });
        }
      }
      cursor = page.cursor;
      await setLocalSetting(db, SYNC_KEYS.pushCursor, String(cursor));
    }
  }

  /**
   * Sends catalog rows changed here since the last push. Returns the hub's
   * revision when it answered, so a pull can be skipped if nothing else changed.
   */
  private async pushCatalog(): Promise<number | undefined> {
    const { db, api, tenantId } = this.options;
    const since = (await getLocalSetting(db, SYNC_KEYS.catalogPushedAt)) ?? "";
    // A second of overlap: a row saved during the push is sent again next time, never missed.
    const mark = new Date(this.options.now().getTime() - 1000).toISOString();
    const rows = await exportCatalogRows(db, tenantId, since);
    // Every kind of row counts, so a change to only a table or a payment type is sent too.
    const { devices: _devices, ...changed } = rows;
    const count = Object.values(changed).reduce((sum, list) => sum + list.length, 0);
    if (count === 0) return undefined;
    const result = await api.pushCatalog(rows);
    await setLocalSetting(db, SYNC_KEYS.catalogPushedAt, mark);
    // Barcode rows the hub kept its own of (ADR 0038): after pulling the hub's rows, the ones now
    // on another product are codes another device gave away first.
    const pushed = new Map(rows.barcodes.map((row) => [row.id, row.productId]));
    for (const row of result.stale) {
      const productId = pushed.get(row.id);
      if (row.table === "barcodes" && productId) this.codeChecks.set(row.id, productId);
    }
    if (result.applied > 0 || result.stale.length > 0) this.catalogWanted = true;
    return result.revision;
  }

  private async pullCatalog(revisionAfterPush: number | undefined): Promise<boolean> {
    const { db, api } = this.options;
    const known = Number((await getLocalSetting(db, SYNC_KEYS.catalogRevision)) ?? -1);
    if (!this.catalogWanted && (revisionAfterPush === undefined || revisionAfterPush === known)) {
      return false;
    }
    const snapshot = await api.catalog();
    this.catalogWanted = false;
    if (snapshot.revision === known) return false;
    const started = this.options.now().getTime();
    try {
      await applyCatalogRows(db, snapshot.rows, "device");
    } catch (error) {
      // Pulled again on the retry, not left half done until the hub's next catalog change.
      this.catalogWanted = true;
      throw error;
    }
    this.setStatus({
      lastCatalogApply: {
        ms: this.options.now().getTime() - started,
        products: snapshot.rows.products.length,
      },
    });
    await setLocalSetting(db, SYNC_KEYS.catalogRevision, String(snapshot.revision));
    return true;
  }

  /** Stores everyone's events after the hub cursor. Returns whether any were new here. */
  private async pullEvents(): Promise<boolean> {
    const { db, events, api } = this.options;
    let cursor = Number((await getLocalSetting(db, SYNC_KEYS.hubCursor)) ?? 0);
    let knownLogId = await getLocalSetting(db, SYNC_KEYS.hubLogId);
    let changed = false;
    for (;;) {
      const page = await api.pullEvents(cursor, MAX_BATCH);
      if (page.logId !== undefined && page.logId !== knownLogId) {
        const restored = knownLogId !== undefined;
        knownLogId = page.logId;
        await setLocalSetting(db, SYNC_KEYS.hubLogId, page.logId);
        if (restored) {
          // A new log id: the hub was put back from a backup (ADR 0023). Read its log from the
          // start (events already here are skipped), and send everything of this device's again.
          await this.resendEverything();
          await setLocalSetting(db, SYNC_KEYS.hubLogEnd, "0");
          if (cursor > 0) {
            cursor = 0;
            await setLocalSetting(db, SYNC_KEYS.hubCursor, "0");
            continue;
          }
        }
      }
      if (!page.more && page.cursor < Math.max(cursor, await this.logEnd())) {
        // The hub's log ends before what this device has read of it, or before where it said
        // this device's last push reached, with no new log id: an older hub restored from a
        // backup, or one that lost its last writes in a power cut (maybe before this device
        // read them back). Send this device's own events and catalog again and read on from
        // where its log ends.
        await this.resendEverything();
        await setLocalSetting(db, SYNC_KEYS.hubLogEnd, String(page.cursor));
      }
      if (page.events.length > 0) {
        // The hub and other devices may run another release: keep what this one doesn't know,
        // and the replays skip types it can't apply (ADR 0030).
        const { inserted } = await events.append(page.events.map(readEvent));
        changed ||= inserted.length > 0;
      }
      cursor = page.cursor;
      await setLocalSetting(db, SYNC_KEYS.hubCursor, String(cursor));
      if (!page.more) return changed;
    }
  }

  /** Where the hub said its log reached after this device's pushes (0 when unknown). */
  private async logEnd(): Promise<number> {
    return Number((await getLocalSetting(this.options.db, SYNC_KEYS.hubLogEnd)) ?? 0);
  }

  private async noteLogEnd(reached: number): Promise<void> {
    if (reached > (await this.logEnd())) {
      await setLocalSetting(this.options.db, SYNC_KEYS.hubLogEnd, String(reached));
    }
  }

  /** Sends this device's events and catalog again (the hub keeps one copy), then refetches. */
  private async resendEverything(): Promise<void> {
    const { db } = this.options;
    await setLocalSetting(db, SYNC_KEYS.pushCursor, "0");
    await setLocalSetting(db, SYNC_KEYS.catalogPushedAt, "");
    await setLocalSetting(db, SYNC_KEYS.catalogRevision, "-1");
    this.catalogWanted = true;
    this.again = true;
  }

  private async pullExtras(): Promise<boolean> {
    const { db, api } = this.options;
    const next = JSON.stringify(await api.extras());
    this.extrasWanted = false;
    if (next === (await getLocalSetting(db, SYNC_KEYS.extras))) return false;
    await setLocalSetting(db, SYNC_KEYS.extras, next);
    return true;
  }

  private async onLive(message: LiveServerMessage): Promise<void> {
    this.liveRetries = 0;
    if (message.type === "ready") {
      this.setStatus({ live: true });
      this.options.onGuest?.();
      // The hub may have restarted and forgotten the display state: send it again (ADR 0041).
      this.options.onDisplay?.();
      this.catalogWanted = true;
      this.extrasWanted = true;
      this.kick();
      return;
    }
    if (message.type === "removed") {
      // The next request is refused, which stops syncing and says why.
      this.kick();
      return;
    }
    if (message.type === "guest") {
      this.options.onGuest?.();
      return;
    }
    // Before the catalog's fall-through below, which takes any other message for a catalog notice.
    if (message.type === "display") {
      this.options.onDisplay?.();
      return;
    }
    const { db } = this.options;
    if (message.type === "events") {
      const cursor = Number((await getLocalSetting(db, SYNC_KEYS.hubCursor)) ?? 0);
      if (message.cursor > cursor) this.kick();
      return;
    }
    const revision = Number((await getLocalSetting(db, SYNC_KEYS.catalogRevision)) ?? -1);
    if (message.revision !== revision) {
      this.catalogWanted = true;
      this.kick();
    }
  }

  private connectLive(): void {
    if (this.stopped) return;
    this.liveConnection = this.options.api.live({
      onMessage: (message) => {
        void this.onLive(message);
      },
      onClose: () => {
        this.liveConnection = undefined;
        this.setStatus({ live: false });
        if (this.stopped) return;
        // The hub may have gone: a sync finds out (offline, so the hub follower starts looking)
        // instead of "Up to date" staying on screen until the next sale. Backing off, it's a no-op.
        this.kick();
        this.liveRetries += 1;
        this.liveTimer = this.options.timers.setTimeout(
          () => this.connectLive(),
          (this.options.backoff ?? defaultBackoff)(this.liveRetries),
        );
      },
    });
  }

  private fail(error: unknown): void {
    const kind = (error as { kind?: unknown }).kind;
    const message = error instanceof Error ? error.message : String(error);
    if (kind === "unauthorized" || kind === "version") {
      // Retrying can't help: the device was removed, or one side needs an update.
      this.setStatus({ state: "error", error: message, stoppedBy: kind });
      this.stopped = true;
      this.liveConnection?.close();
      return;
    }
    this.failures += 1;
    this.setStatus({ state: kind === "unreachable" ? "offline" : "error", error: message });
    const delay = (this.options.backoff ?? defaultBackoff)(this.failures);
    this.retryTimer = this.options.timers.setTimeout(() => {
      this.retryTimer = undefined;
      this.kick();
    }, delay);
  }

  private setStatus(changes: Partial<SyncStatus>): void {
    const next = { ...this.status_, ...changes };
    for (const key of Object.keys(next) as (keyof SyncStatus)[]) {
      if (next[key] === undefined) delete next[key];
    }
    this.status_ = next;
    this.options.onStatus?.(next);
  }
}
