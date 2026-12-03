import type { JobDefinition, PluginContext } from "@openkedai/plugin-sdk";

/** When a job runs next after `from`: N minutes later, or the next `HH:MM` local time. */
export function nextRunAt(schedule: JobDefinition["schedule"], from: Date): Date {
  if ("everyMinutes" in schedule) return new Date(from.getTime() + schedule.everyMinutes * 60_000);
  const [hours, minutes] = schedule.dailyAt.split(":").map(Number) as [number, number];
  const next = new Date(from);
  next.setHours(hours, minutes, 0, 0);
  if (next <= from) next.setDate(next.getDate() + 1);
  return next;
}

export type JobStatus = { id: string; nextRunAt?: string; lastRunAt?: string; lastError?: string };

/**
 * Runs one plugin job for one tenant on its schedule, with timers only. A run
 * that is still going when the next is due is skipped; errors are logged and
 * the schedule carries on.
 */
export class JobRunner {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;
  private next: Date | undefined;
  private lastRunAt: Date | undefined;
  private lastError: string | undefined;

  private readonly job: JobDefinition;
  private readonly ctx: PluginContext;
  private readonly now: () => Date;

  constructor(job: JobDefinition, ctx: PluginContext, now: () => Date = () => new Date()) {
    this.job = job;
    this.ctx = ctx;
    this.now = now;
  }

  start(): void {
    this.schedule();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
  }

  status(): JobStatus {
    return {
      id: this.job.id,
      ...(this.next && !this.stopped && { nextRunAt: this.next.toISOString() }),
      ...(this.lastRunAt && { lastRunAt: this.lastRunAt.toISOString() }),
      ...(this.lastError !== undefined && { lastError: this.lastError }),
    };
  }

  private schedule(): void {
    if (this.stopped) return;
    const now = this.now();
    this.next = nextRunAt(this.job.schedule, now);
    // setTimeout can't wait longer than about 24.8 days; a daily job never needs to.
    this.timer = setTimeout(() => this.fire(), this.next.getTime() - now.getTime());
    this.timer.unref?.();
  }

  private fire(): void {
    this.timer = undefined;
    if (!this.running) {
      this.lastRunAt = this.now();
      this.running = this.run().finally(() => {
        this.running = undefined;
      });
    }
    this.schedule();
  }

  private async run(): Promise<void> {
    try {
      await this.job.run(this.ctx);
      this.lastError = undefined;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.ctx.log.error("Job failed", { job: this.job.id, error: this.lastError });
    }
  }
}
