import type { SyncStatus } from "./engine";

type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (timer: unknown) => void;
};

declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

export type HubFollowerOptions<Found> = {
  /** Looks for the hub on the network: where it is now, or null (`locateHub`). */
  search: () => Promise<Found | null>;
  /** The hub was found, at a new address or at its old one. */
  onFound: (found: Found) => void;
  /** While a search runs, so the hub panel can say so. */
  onSearching?: (searching: boolean) => void;
  /** How long the hub must stay lost before the first search. Default 5 s. */
  firstAfterMs?: number;
  /** Between searches while it stays lost. Default 20 s. */
  everyMs?: number;
  timers?: Timers;
};

/**
 * Follows a hub that moved (M8.5, ADR 0022): fed the sync engine's status, it
 * starts looking for the hub on the network once the hub stops answering, or
 * when the hub at the old address doesn't know this device (another hub took
 * its address), and keeps looking until it is found or answers again.
 */
export class HubFollower<Found> {
  private readonly options: HubFollowerOptions<Found>;
  private readonly firstAfterMs: number;
  private readonly everyMs: number;
  private readonly timers: Timers;
  private timer: unknown;
  private searching = false;
  private lost = false;
  private stopped = false;

  constructor(options: HubFollowerOptions<Found>) {
    this.options = options;
    this.firstAfterMs = options.firstAfterMs ?? 5000;
    this.everyMs = options.everyMs ?? 20_000;
    this.timers = options.timers ?? {
      setTimeout: (run, ms) => setTimeout(run, ms),
      clearTimeout: (timer) => clearTimeout(timer),
    };
  }

  update(status: SyncStatus): void {
    if (this.stopped) return;
    this.lost = status.state === "offline" || status.stoppedBy === "unauthorized";
    if (!this.lost) this.cancel();
    else if (this.timer === undefined && !this.searching) this.schedule(this.firstAfterMs);
  }

  stop(): void {
    this.stopped = true;
    this.cancel();
  }

  private schedule(ms: number): void {
    this.timer = this.timers.setTimeout(() => {
      this.timer = undefined;
      void this.search();
    }, ms);
  }

  private cancel(): void {
    if (this.timer === undefined) return;
    this.timers.clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async search(): Promise<void> {
    this.searching = true;
    this.options.onSearching?.(true);
    const found = await this.options.search().catch(() => null);
    this.searching = false;
    this.options.onSearching?.(false);
    if (this.stopped) return;
    if (found) this.options.onFound(found);
    else if (this.lost) this.schedule(this.everyMs);
  }
}
