import type { DisplayState, Timers } from "@openkedai/sync";
import type { DisplaySnapshot } from "./display-state";

/**
 * Publishing the customer display's state (ADR 0041): fire and forget, never on a sale's path.
 * The hub is one sink; a second screen on the till itself could be another.
 */
export interface DisplaySink {
  publish(state: DisplaySnapshot): void;
}

export type HubDisplaySinkOptions = {
  /** `POST /api/display/state`, giving up after 2 s (the client's `displayState`). */
  send: (state: DisplayState) => Promise<{ watching: number }>;
  timers: Timers;
  /** A new id per app start. */
  session: string;
  /** Wait before retrying a failed send once; default 2000 ms. */
  retryMs?: number;
};

const IDLE: DisplaySnapshot = { phase: "idle" };

/**
 * Sends the newest state to the hub: one request in flight; states published meanwhile replace
 * each other and only the newest goes next; a state equal to the last one sent isn't sent; a
 * failure is retried once after `retryMs`, then waits for the next `publish` or `wake`.
 *
 * Quiet until the hub says a display watches: only an idle state leaves the till, once per
 * `wake`, so no order is sent for a display nobody paired. An answer with `watching > 0` makes
 * it send every change; `watching: 0` makes it quiet again.
 */
export class HubDisplaySink implements DisplaySink {
  private readonly options: HubDisplaySinkOptions;
  private latest: DisplaySnapshot = IDLE;
  /** JSON of the last state the hub took, to skip sending it again. */
  private lastSent: string | undefined;
  private watching = false;
  private inFlight = false;
  /** Send even if equal to the last one: the hub may have lost it (a restart, a new display). */
  private force = false;
  /** After a failure, nothing is sent until the retry, a publish or a wake. */
  private blocked = false;
  private retried = false;
  private retryTimer: unknown;
  private seq = 0;

  constructor(options: HubDisplaySinkOptions) {
    this.options = options;
  }

  /** Whether the hub's last answer said a display follows this till. */
  get isWatched(): boolean {
    return this.watching;
  }

  /** Returns at once; never throws. */
  publish(state: DisplaySnapshot): void {
    this.latest = state;
    this.unblock();
    this.pump();
  }

  /** The live connection opened, or the hub said a display came or went: send the newest state. */
  wake(): void {
    this.force = true;
    this.unblock();
    this.pump();
  }

  /** Stops a pending retry (the app is closing or the hub was left). */
  stop(): void {
    this.options.timers.clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private unblock(): void {
    this.blocked = false;
    this.retried = false;
    this.stop();
  }

  private pump(): void {
    if (this.inFlight || this.blocked) return;
    const next = this.watching ? this.latest : IDLE;
    const json = JSON.stringify(next);
    // Quiet: only a wake sends (an idle state, to learn whether a display watches).
    if (!this.watching && !this.force) return;
    if (!this.force && json === this.lastSent) return;
    this.force = false;
    this.inFlight = true;
    const state: DisplayState = { ...next, session: this.options.session, seq: ++this.seq };
    Promise.resolve()
      .then(() => this.options.send(state))
      .then(
        (reply) => {
          this.lastSent = json;
          this.watching = reply.watching > 0;
          this.retried = false;
        },
        () => this.failed(),
      )
      .finally(() => {
        this.inFlight = false;
        this.pump();
      })
      .catch(() => undefined);
  }

  private failed(): void {
    this.blocked = true;
    if (this.retried) return;
    this.retried = true;
    this.retryTimer = this.options.timers.setTimeout(() => {
      this.retryTimer = undefined;
      this.blocked = false;
      this.force = true;
      this.pump();
    }, this.options.retryMs ?? 2000);
  }
}
