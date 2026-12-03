import {
  createStockProjector,
  type EventStore,
  type SqliteDatabase,
  type StockProjector,
  type StockProjectorStatus,
} from "@openkedai/db";

/**
 * The device's stock projection (ADR 0040): the db package's projector, with a way for the
 * screens to hear when it moves and a `kick` that runs it in the background. Selling never
 * waits on it: a sale's close starts a catch-up and goes on; screens reload when it ends.
 */
export type DeviceStockStatus = StockProjectorStatus & {
  /** The last run's failure, if it failed; the next run tries again. */
  error?: string;
  /** When the last run finished (ISO), or null before the first. */
  doneAt: string | null;
};

export type DeviceStock = {
  /** Catches up and resolves when done; never throws (a failure is kept in `status().error`). */
  catchUp(): Promise<void>;
  /** Starts a catch-up in the background. */
  kick(): void;
  status(): DeviceStockStatus;
  /** Called on every change of status; returns the unsubscribe. */
  subscribe(listener: (status: DeviceStockStatus) => void): () => void;
};

/** One projection per database: two projectors on one database undo each other's history rows. */
const shared = new WeakMap<SqliteDatabase, DeviceStock>();

/**
 * This database's projection, made on first use and shared after: every POS context opened on
 * the same database (setup, joining a hub, a restart of the provider) catches up through it.
 */
export function deviceStockFor(
  db: SqliteDatabase,
  events: EventStore,
  now: () => Date = () => new Date(),
): DeviceStock {
  const found = shared.get(db);
  if (found) return found;
  const made = createDeviceStock(db, events, now);
  shared.set(db, made);
  return made;
}

function createDeviceStock(db: SqliteDatabase, events: EventStore, now: () => Date): DeviceStock {
  const listeners = new Set<(status: DeviceStockStatus) => void>();
  let status: DeviceStockStatus = {
    rebuilding: false,
    processed: 0,
    behind: false,
    doneAt: null,
  };
  const set = (change: Partial<DeviceStockStatus>) => {
    status = { ...status, ...change };
    for (const listener of listeners) listener(status);
  };
  const projector: StockProjector = createStockProjector(db, events, {
    now,
    onProgress: (progress) => set(progress),
  });

  const catchUp = async () => {
    try {
      await projector.catchUp();
      set({ behind: false, rebuilding: false, doneAt: now().toISOString(), error: undefined });
    } catch (caught) {
      set({
        behind: false,
        rebuilding: false,
        error: caught instanceof Error ? caught.message : String(caught),
      });
    }
  };

  return {
    catchUp,
    kick: () => void catchUp(),
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
