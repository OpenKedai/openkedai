import type { AnyEvent } from "@openkedai/core";
import { createEventFactory } from "@openkedai/events";
import type { Credentials, KitchenFeed, KitchenTicket } from "@openkedai/sync";
import { createHubClient, type HubClient, type LiveConnection } from "./hub";
import { type FetchLike, HubError, type SocketFactory } from "./runtime";

declare function setTimeout(run: () => void, ms: number): unknown;
declare function clearTimeout(timer: unknown): void;

/** Where a screen keeps its pairing, station and unsent bumps: `localStorage` in a browser. */
export type KitchenStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/**
 * - `unpaired`: needs a pairing code;
 * - `connecting`: paired, first contact with the hub;
 * - `live`: the hub's live connection is open;
 * - `offline`: the hub can't be reached; tickets are as they were, bumps wait;
 * - `removed`: the hub removed this screen; it needs pairing again;
 * - `outdated`: the hub no longer serves this page's API version; the page should load
 *   again from the hub (ADR 0035).
 */
export type KitchenStatus = "unpaired" | "connecting" | "live" | "offline" | "removed" | "outdated";

export type KitchenView = {
  status: KitchenStatus;
  feed: KitchenFeed | null;
  /** When the feed last came from the hub, by this screen's clock (ms). */
  updatedAt: number | null;
  /** Bumps and recalls not sent to the hub yet. */
  unsent: number;
};

export type KitchenScreenOptions = {
  /** The hub, e.g. the page's own origin. */
  baseUrl: string;
  storage: KitchenStorage;
  onChange: (view: KitchenView) => void;
  fetch?: FetchLike;
  socket?: SocketFactory;
  now?: () => Date;
};

type Saved = Pick<Credentials, "tenantId" | "outletId" | "deviceId" | "deviceToken">;
type Unsent = { ticketId: string; event: AnyEvent };

const KEYS = {
  device: "openkedai.kds.device",
  seq: "openkedai.kds.seq",
  station: "openkedai.kds.station",
  outbox: "openkedai.kds.outbox",
};

/** How long to wait before reconnecting, growing to a cap. */
const RETRY_MS = [1000, 2000, 4000, 8000, 10_000];
/** A check while live, in case a notice was missed. */
const POLL_MS = 30_000;

/**
 * A kitchen display (ADR 0026), in plain TypeScript for the hub's `/kds` page and tests.
 * It is paired like a device, listens on the hub's live connection, and records bumps and
 * recalls as events through `/api/events`. Bumps made while the hub is away are kept and
 * sent when it is back; the screen shows them at once.
 */
export class KitchenScreen {
  private view: KitchenView;
  private client: HubClient | undefined;
  private live: LiveConnection | undefined;
  private timer: unknown;
  private retries = 0;
  private running = false;
  private refreshing: Promise<void> | undefined;
  private again = false;

  private readonly options: KitchenScreenOptions;

  constructor(options: KitchenScreenOptions) {
    this.options = options;
    const saved = this.saved();
    this.view = {
      status: saved ? "connecting" : "unpaired",
      feed: null,
      updatedAt: null,
      unsent: this.outbox().length,
    };
    if (saved) this.client = this.clientFor(saved);
  }

  get state(): KitchenView {
    return this.view;
  }

  get stationId(): string | undefined {
    return this.options.storage.getItem(KEYS.station) ?? undefined;
  }

  /** Pairs with a code from the back office or a POS, then starts. */
  async pair(code: string, deviceName: string): Promise<void> {
    const credentials = await createHubClient(this.clientOptions()).pair({ code, deviceName });
    const saved: Saved = {
      tenantId: credentials.tenantId,
      outletId: credentials.outletId,
      deviceId: credentials.deviceId,
      deviceToken: credentials.deviceToken,
    };
    const { storage } = this.options;
    storage.setItem(KEYS.device, JSON.stringify(saved));
    storage.setItem(KEYS.seq, "0");
    storage.removeItem(KEYS.outbox);
    this.client = this.clientFor(saved);
    this.set({ status: "connecting", unsent: 0 });
    this.start();
  }

  /** Forgets the pairing, for a screen to be paired again or handed to another shop. */
  unpair(): void {
    this.stop();
    for (const key of Object.values(KEYS)) this.options.storage.removeItem(key);
    this.client = undefined;
    this.set({ status: "unpaired", feed: null, updatedAt: null, unsent: 0 });
  }

  selectStation(stationId: string | null): void {
    if (stationId) this.options.storage.setItem(KEYS.station, stationId);
    else this.options.storage.removeItem(KEYS.station);
    void this.refresh();
  }

  /** Connects and keeps the screen up to date until `stop()`. */
  start(): void {
    if (!this.client || this.running) return;
    this.running = true;
    this.connect();
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.timer);
    const live = this.live;
    this.live = undefined;
    live?.close();
  }

  /** The station finished the ticket: it moves to the done list. */
  bump(ticket: KitchenTicket): Promise<void> {
    return this.record(ticket, "order.kitchen_bumped");
  }

  /** Brings a finished ticket back. */
  recall(ticket: KitchenTicket): Promise<void> {
    return this.record(ticket, "order.kitchen_recalled");
  }

  /** Fetches the station's tickets now (also after every notice from the hub). */
  async refresh(): Promise<void> {
    // One fetch at a time; a notice during one asks for another after it.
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
      await this.flush();
      const feed = await client.kitchen(this.stationId);
      if (this.stationId && !feed.station) this.options.storage.removeItem(KEYS.station);
      this.set({ feed: this.overlay(feed), updatedAt: this.now().getTime() });
    } catch (error) {
      this.failed(error);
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
        if (this.view.status !== "removed") this.set({ status: "offline" });
        // A token the hub no longer knows closes the socket too: ask once to find out.
        void this.refresh();
        clearTimeout(this.timer);
        const wait = RETRY_MS[Math.min(this.retries, RETRY_MS.length - 1)] as number;
        this.retries += 1;
        this.timer = setTimeout(() => this.connect(), wait);
      },
    });
  }

  private poll(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.view.status !== "live") return;
      void this.refresh();
      this.poll();
    }, POLL_MS);
  }

  private async record(
    ticket: KitchenTicket,
    type: "order.kitchen_bumped" | "order.kitchen_recalled",
  ): Promise<void> {
    const saved = this.saved();
    const stationId = this.stationId;
    if (!saved || !stationId) return;
    const { storage } = this.options;
    const create = createEventFactory({
      tenantId: saved.tenantId,
      outletId: saved.outletId,
      deviceId: saved.deviceId,
      nextDeviceSeq: () => {
        const next = Number(storage.getItem(KEYS.seq) ?? "0") + 1;
        storage.setItem(KEYS.seq, String(next));
        return next;
      },
      now: () => this.now(),
    });
    const event = create(
      type,
      { stationId, lineIds: ticket.lines.map((line) => line.lineId) },
      // A screen has no one signed in: its own id says which screen did it.
      { staffId: saved.deviceId, orderId: ticket.orderId },
    );
    const outbox = [...this.outbox(), { ticketId: ticket.id, event }];
    storage.setItem(KEYS.outbox, JSON.stringify(outbox));
    const feed = this.view.feed && this.overlay(this.view.feed);
    this.set({ feed, unsent: outbox.length });
    await this.refresh();
  }

  /** Sends unsent bumps, oldest first; the hub ignores any it already has. */
  private async flush(): Promise<void> {
    const outbox = this.outbox();
    if (!this.client || outbox.length === 0) return;
    await this.client.pushEvents(outbox.map((entry) => entry.event));
    const sent = new Set(outbox.map((entry) => entry.event.id));
    const left = this.outbox().filter((entry) => !sent.has(entry.event.id));
    if (left.length > 0) this.options.storage.setItem(KEYS.outbox, JSON.stringify(left));
    else this.options.storage.removeItem(KEYS.outbox);
    this.set({ unsent: left.length });
  }

  /** The feed with unsent bumps and recalls already applied, so the screen answers at once. */
  private overlay(feed: KitchenFeed): KitchenFeed {
    const unsent = this.outbox();
    if (unsent.length === 0) return feed;
    let tickets = [...feed.tickets];
    let done = [...feed.done];
    for (const { ticketId, event } of unsent) {
      if (event.type === "order.kitchen_bumped") {
        const ticket = tickets.find((candidate) => candidate.id === ticketId);
        if (!ticket) continue;
        tickets = tickets.filter((candidate) => candidate !== ticket);
        done = [{ ...ticket, bumped: { at: event.occurredAt, by: event.staffId } }, ...done];
      } else {
        const ticket = done.find((candidate) => candidate.id === ticketId);
        if (!ticket) continue;
        done = done.filter((candidate) => candidate !== ticket);
        const { bumped: _, ...back } = ticket;
        tickets = [...tickets, back].sort(
          (a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt) || a.id.localeCompare(b.id),
        );
      }
    }
    return { ...feed, tickets, done };
  }

  private failed(error: unknown): void {
    if (error instanceof HubError && error.kind === "unauthorized") {
      this.removed();
      return;
    }
    if (error instanceof HubError && error.kind === "version") {
      // The hub was updated past this page's API version (ADR 0035). The page is the hub's
      // own, so loading it again brings the matching one; unsent bumps stay in storage.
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
    this.options.storage.removeItem(KEYS.device);
    this.options.storage.removeItem(KEYS.outbox);
    this.client = undefined;
    this.set({ status: "removed", unsent: 0 });
  }

  private saved(): Saved | undefined {
    const raw = this.options.storage.getItem(KEYS.device);
    return raw ? (JSON.parse(raw) as Saved) : undefined;
  }

  private outbox(): Unsent[] {
    const raw = this.options.storage.getItem(KEYS.outbox);
    return raw ? (JSON.parse(raw) as Unsent[]) : [];
  }

  private clientFor(saved: Saved): HubClient {
    return createHubClient({ ...this.clientOptions(), token: saved.deviceToken });
  }

  private clientOptions() {
    return {
      baseUrl: this.options.baseUrl,
      timeoutMs: 8000,
      ...(this.options.fetch && { fetch: this.options.fetch }),
      ...(this.options.socket && { socket: this.options.socket }),
    };
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  private set(changes: Partial<KitchenView>): void {
    this.view = { ...this.view, ...changes };
    this.options.onChange(this.view);
  }
}
