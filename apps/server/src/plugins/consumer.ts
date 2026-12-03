import type { EventStore } from "@openkedai/db";
import type { EventHandler, EventPattern, PluginContext, PluginEvent } from "@openkedai/plugin-sdk";
import { matches } from "./registry";
import type { PluginDatabase } from "./storage";

export type ConsumerStatus = {
  state: "idle" | "running" | "failing" | "stopped";
  /** Position in the tenant's log the plugin has handled up to. */
  cursor: number;
  failures: number;
  failedEventId?: string;
  lastError?: string;
  retryAt?: string;
};

export type ConsumerOptions = {
  store: EventStore;
  db: PluginDatabase;
  handlers: readonly { patterns: readonly EventPattern[]; handler: EventHandler }[];
  ctx: PluginContext;
  /** Events read per query. */
  batchSize?: number;
  /** Delay before retry number `failures` (1, 2, …). */
  backoff?: (failures: number) => number;
  now?: () => Date;
};

/** 1 s, 2 s, 4 s… up to 5 minutes. */
export const defaultBackoff = (failures: number) => Math.min(1000 * 2 ** (failures - 1), 300_000);

/**
 * Feeds one plugin the events of one tenant's log, in storage order, from a
 * cursor saved in the plugin's own database (ADR 0018). It wakes when told new
 * events were stored, never polls, and handles one event at a time. A handler
 * that throws holds the plugin at that event and retries with backoff; it never
 * affects storing events or other plugins.
 */
export class EventConsumer {
  private readonly options: Required<Omit<ConsumerOptions, "now">> & { now: () => Date };
  private cursor: number;
  private failures = 0;
  private failure: { eventId: string; error: string; retryAt: Date } | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: ConsumerOptions) {
    this.options = {
      batchSize: 50,
      backoff: defaultBackoff,
      now: () => new Date(),
      ...options,
    };
    this.cursor = options.db.cursor();
  }

  /** New events were stored: handle them now, unless waiting to retry. */
  notify(): void {
    if (this.stopped || this.timer) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.drain().finally(() => {
      this.running = undefined;
    });
  }

  /** Resolves once everything stored so far has been handled (or a handler failed). */
  async settled(): Promise<void> {
    while (this.running) await this.running;
  }

  /** Skips the event a handler keeps failing on, then carries on. */
  async skip(): Promise<boolean> {
    if (!this.failure) return false;
    await this.settled();
    const { cursor } = await this.options.store.since(this.cursor, 1);
    this.save(cursor);
    this.clearFailure();
    this.notify();
    return true;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.clearTimer();
    await this.settled();
  }

  status(): ConsumerStatus {
    const state = this.stopped
      ? "stopped"
      : this.failure
        ? "failing"
        : this.running
          ? "running"
          : "idle";
    return {
      state,
      cursor: this.cursor,
      failures: this.failures,
      ...(this.failure && {
        failedEventId: this.failure.eventId,
        lastError: this.failure.error,
        retryAt: this.failure.retryAt.toISOString(),
      }),
    };
  }

  private async drain(): Promise<void> {
    const { store, batchSize, handlers, ctx } = this.options;
    do {
      this.again = false;
      for (;;) {
        if (this.stopped) return;
        const start = this.cursor;
        const { events, cursor } = await store.since(start, batchSize);
        if (events.length === 0) break;
        for (const [index, event] of events.entries()) {
          try {
            for (const { patterns, handler } of handlers) {
              if (matches(patterns, event.type)) await handler(event as PluginEvent, ctx);
            }
          } catch (error) {
            // Keep the events before this one as handled.
            if (index > 0) this.save((await store.since(start, index)).cursor);
            this.fail(event.id, error);
            return;
          }
          if (this.stopped) {
            this.save((await store.since(start, index + 1)).cursor);
            return;
          }
        }
        this.save(cursor);
      }
    } while (this.again);
    if (this.failures > 0) {
      ctx.log.info("Event handlers recovered", { failures: this.failures });
      this.clearFailure();
    }
  }

  private save(cursor: number): void {
    this.cursor = cursor;
    this.options.db.setCursor(cursor);
  }

  private fail(eventId: string, error: unknown): void {
    this.failures += 1;
    const delay = this.options.backoff(this.failures);
    const message = error instanceof Error ? error.message : String(error);
    this.failure = {
      eventId,
      error: message,
      retryAt: new Date(this.options.now().getTime() + delay),
    };
    this.options.ctx.log.error("Event handler failed; will retry", {
      eventId,
      error: message,
      failures: this.failures,
      retryInMs: delay,
    });
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.notify();
    }, delay);
    this.timer.unref?.();
  }

  private clearFailure(): void {
    this.failures = 0;
    this.failure = undefined;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
