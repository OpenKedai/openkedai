import type { DisplayCredentials, DisplayFeed } from "@openkedai/sync";
import { createHubClient, type HubClient, type LiveConnection } from "./hub";
import type { KitchenStorage } from "./kitchen-screen";
import { type FetchLike, HubError, type SocketFactory } from "./runtime";

declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

/**
 * - `unpaired`: needs a display pairing code;
 * - `connecting`: paired, first contact with the hub;
 * - `live`: the hub's live connection is open;
 * - `offline`: the hub can't be reached;
 * - `removed`: the hub removed this display; it needs pairing again;
 * - `outdated`: the hub no longer serves this page's API version: load the page again (ADR 0035).
 */
export type DisplayStatus = "unpaired" | "connecting" | "live" | "offline" | "removed" | "outdated";

export type DisplayScreen = "pairing" | "idle" | "order" | "payment" | "thanks";

export type DisplayView = {
  status: DisplayStatus;
  feed: DisplayFeed | null;
  /** When the feed last came from the hub, by this display's clock (ms). */
  updatedAt: number | null;
  /** What to show now, by the rules of ADR 0041 (idle after 60 s offline, thanks at most 30 s). */
  screen: DisplayScreen;
  /** The shop's static DuitNow QR (a `data:` URL) while the state asks for it, else null. */
  qrImage: string | null;
};

type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (timer: unknown) => void;
};

export type CustomerDisplayOptions = {
  /** The hub, e.g. the page's own origin. */
  baseUrl: string;
  storage: KitchenStorage;
  onChange: (view: DisplayView) => void;
  fetch?: FetchLike;
  socket?: SocketFactory;
  now?: () => Date;
  timers?: Timers;
};

/** Where a display keeps its pairing (and, for the page, its own language before pairing). */
export const DISPLAY_KEYS = {
  device: "openkedai.display.device",
  language: "openkedai.display.language",
} as const;

/** A lost hub blanks the display after this long, so a stale order doesn't stay on show. */
export const DISPLAY_OFFLINE_MS = 60_000;
/** A thank-you never stays longer than this, even if the till went quiet. */
export const DISPLAY_THANKS_MS = 30_000;
const RETRY_MS = [1000, 2000, 4000, 8000, 10_000];
const POLL_MS = 30_000;

type Saved = Pick<
  DisplayCredentials,
  "tenantId" | "outletId" | "deviceId" | "registerId" | "displayToken"
>;

/**
 * A customer display (ADR 0041), in plain TypeScript for the hub's `/display` page and tests:
 * paired with a display pairing code, it listens on the live connection and fetches its till's
 * state when told (and every 30 s, in case a notice was missed). Built like `KitchenScreen`.
 */
export class CustomerDisplay {
  private readonly options: CustomerDisplayOptions;
  private readonly timers: Timers;
  private view: DisplayView;
  private client: HubClient | undefined;
  private live: LiveConnection | undefined;
  private timer: unknown;
  /** Re-reads the screen when the offline grace or a thank-you runs out. */
  private screenTimer: unknown;
  private retries = 0;
  private running = false;
  private refreshing: Promise<void> | undefined;
  private again = false;
  private qr: { version: number; image: string | null } | undefined;
  private fetchingQr: number | undefined;
  /** When the current thank-you (by its session and seq) first showed. */
  private thanks: { key: string; since: number } | undefined;

  constructor(options: CustomerDisplayOptions) {
    this.options = options;
    this.timers = options.timers ?? {
      setTimeout: (run, ms) => setTimeout(run, ms),
      clearTimeout: (timer) => clearTimeout(timer),
    };
    const saved = this.saved();
    this.view = {
      status: saved ? "connecting" : "unpaired",
      feed: null,
      updatedAt: null,
      screen: saved ? "idle" : "pairing",
      qrImage: null,
    };
    if (saved) this.client = this.clientFor(saved);
  }

  get state(): DisplayView {
    return this.view;
  }

  /** Pairs with a code from the till or the back office, then starts. */
  async pair(code: string, name: string): Promise<void> {
    const credentials = await createHubClient(this.clientOptions()).displayPair({ code, name });
    const saved: Saved = {
      tenantId: credentials.tenantId,
      outletId: credentials.outletId,
      deviceId: credentials.deviceId,
      registerId: credentials.registerId,
      displayToken: credentials.displayToken,
    };
    this.options.storage.setItem(DISPLAY_KEYS.device, JSON.stringify(saved));
    this.client = this.clientFor(saved);
    this.qr = undefined;
    this.set({ status: "connecting", feed: null, updatedAt: null });
    this.start();
  }

  /** Forgets the pairing, for the display to be paired again. */
  unpair(): void {
    this.stop();
    this.options.storage.removeItem(DISPLAY_KEYS.device);
    this.client = undefined;
    this.qr = undefined;
    this.set({ status: "unpaired", feed: null, updatedAt: null });
  }

  /** Connects and keeps the display up to date until `stop()`. */
  start(): void {
    if (!this.client || this.running) return;
    this.running = true;
    this.connect();
    void this.refresh();
  }

  stop(): void {
    this.running = false;
    this.timers.clearTimeout(this.timer);
    this.timers.clearTimeout(this.screenTimer);
    const live = this.live;
    this.live = undefined;
    live?.close();
  }

  /** Fetches the feed now (also after every notice from the hub). */
  async refresh(): Promise<void> {
    if (this.refreshing) {
      this.again = true;
      return this.refreshing;
    }
    this.refreshing = this.fetchFeed().finally(() => {
      this.refreshing = undefined;
      if (this.again) {
        this.again = false;
        void this.refresh();
      }
    });
    return this.refreshing;
  }

  private async fetchFeed(): Promise<void> {
    const client = this.client;
    if (!client) return;
    try {
      const feed = await client.display();
      if (client !== this.client) return;
      this.set({ feed, updatedAt: this.now() });
      void this.fetchQr(client, feed);
    } catch (error) {
      this.failed(error);
    }
  }

  /** The static QR image, fetched once per `qrVersion` and only when a state asks for it. */
  private async fetchQr(client: HubClient, feed: DisplayFeed): Promise<void> {
    const wanted = feed.state?.payment?.qr?.kind === "static" && feed.staticQr;
    if (!wanted || this.qr?.version === feed.qrVersion || this.fetchingQr === feed.qrVersion) {
      return;
    }
    this.fetchingQr = feed.qrVersion;
    try {
      const { image } = await client.displayQr();
      this.qr = { version: feed.qrVersion, image };
      this.set({});
    } catch (error) {
      this.failed(error);
    } finally {
      this.fetchingQr = undefined;
    }
  }

  private connect(): void {
    const client = this.client;
    if (!client || !this.running) return;
    this.live = client.live({
      onMessage: (message) => {
        if (message.type === "ready") {
          this.retries = 0;
          this.set({ status: "live" });
          this.poll();
          void this.refresh();
        } else if (message.type === "removed") {
          this.removed();
        } else {
          void this.refresh();
        }
      },
      onClose: () => {
        this.live = undefined;
        if (!this.running) return;
        if (this.view.status !== "removed" && this.view.status !== "outdated") {
          this.set({ status: "offline" });
        }
        // A token the hub no longer knows closes the socket too: ask once to find out.
        void this.refresh();
        this.timers.clearTimeout(this.timer);
        const wait = RETRY_MS[Math.min(this.retries, RETRY_MS.length - 1)] as number;
        this.retries += 1;
        this.timer = this.timers.setTimeout(() => this.connect(), wait);
      },
    });
  }

  private poll(): void {
    this.timers.clearTimeout(this.timer);
    this.timer = this.timers.setTimeout(() => {
      if (this.view.status !== "live") return;
      void this.refresh();
      this.poll();
    }, POLL_MS);
  }

  private failed(error: unknown): void {
    if (error instanceof HubError && error.kind === "unauthorized") {
      this.removed();
      return;
    }
    if (error instanceof HubError && error.kind === "version") {
      // The hub was updated past this page's API version (ADR 0035): the page is the hub's
      // own, so loading it again brings the matching one.
      this.stop();
      this.set({ status: "outdated" });
      return;
    }
    if (this.view.status !== "removed" && this.view.status !== "outdated") {
      this.set({ status: "offline" });
    }
  }

  private removed(): void {
    this.stop();
    this.options.storage.removeItem(DISPLAY_KEYS.device);
    this.client = undefined;
    this.qr = undefined;
    this.set({ status: "removed", feed: null, updatedAt: null });
  }

  /** What to show now, and when to look again (the offline grace or a thank-you running out). */
  private screenOf(view: DisplayView): { screen: DisplayScreen; recheckIn?: number } {
    if (view.status === "unpaired" || view.status === "removed") return { screen: "pairing" };
    const state = view.feed?.state;
    if (!state || state.phase === "idle") return { screen: "idle" };
    const now = this.now();
    let recheckIn: number | undefined;
    if (view.status !== "live" && view.status !== "connecting" && view.updatedAt !== null) {
      const left = view.updatedAt + DISPLAY_OFFLINE_MS - now;
      if (left <= 0) return { screen: "idle" };
      recheckIn = left;
    }
    if (state.phase === "thanks") {
      const key = `${state.session}:${state.seq}`;
      if (this.thanks?.key !== key) this.thanks = { key, since: now };
      const left = this.thanks.since + DISPLAY_THANKS_MS - now;
      if (left <= 0) return { screen: "idle" };
      recheckIn = Math.min(recheckIn ?? left, left);
    }
    return { screen: state.phase, ...(recheckIn !== undefined && { recheckIn }) };
  }

  private saved(): Saved | undefined {
    const raw = this.options.storage.getItem(DISPLAY_KEYS.device);
    try {
      return raw ? (JSON.parse(raw) as Saved) : undefined;
    } catch {
      return undefined;
    }
  }

  private clientFor(saved: Saved): HubClient {
    return createHubClient({ ...this.clientOptions(), token: saved.displayToken });
  }

  private clientOptions() {
    return {
      baseUrl: this.options.baseUrl,
      timeoutMs: 8000,
      ...(this.options.fetch && { fetch: this.options.fetch }),
      ...(this.options.socket && { socket: this.options.socket }),
    };
  }

  private now(): number {
    return (this.options.now?.() ?? new Date()).getTime();
  }

  private set(changes: Partial<Omit<DisplayView, "screen" | "qrImage">>): void {
    const next = { ...this.view, ...changes };
    const { screen, recheckIn } = this.screenOf(next);
    const asksQr = next.feed?.state?.payment?.qr?.kind === "static";
    const qrImage =
      asksQr && this.qr && this.qr.version === next.feed?.qrVersion ? this.qr.image : null;
    this.view = { ...next, screen, qrImage };
    this.timers.clearTimeout(this.screenTimer);
    if (recheckIn !== undefined) {
      this.screenTimer = this.timers.setTimeout(() => this.set({}), recheckIn + 1);
    }
    this.options.onChange(this.view);
  }
}
