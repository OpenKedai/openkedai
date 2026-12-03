import { fromBase64, toBase64 } from "./base64";
import { cleanPrintError } from "./errors";
import type {
  PrinterConfig,
  PrinterTransport,
  PrintJob,
  PrintJobKind,
  PrintJobStore,
} from "./types";

// Every runtime this runs in (Hermes, browsers, Node) has setTimeout; this package has no DOM or Node types.
declare function setTimeout(run: () => void, ms: number): unknown;

export type PrintQueueOptions = {
  store: PrintJobStore;
  transport: PrinterTransport;
  /** Looks up a printer's current settings. */
  printer: (id: string) => Promise<PrinterConfig | undefined>;
  newId: () => string;
  now?: () => Date;
  /** Timer, for tests. Defaults to setTimeout. */
  schedule?: (run: () => void, ms: number) => unknown;
  /** Seconds to wait before each retry; after the last, the job is marked failed. */
  retryDelays?: number[];
  timeoutMs?: number;
};

/**
 * Prints jobs in the background so checkout never waits on a printer. Jobs are
 * stored first, then sent one at a time per printer, in order (kitchen tickets
 * must not overtake each other). A failed send is retried with growing delays;
 * after the last retry the job is marked failed and waits for a manual retry.
 */
export class PrintQueue {
  private readonly options: Required<Omit<PrintQueueOptions, "now" | "schedule">> & {
    now: () => Date;
    schedule: (run: () => void, ms: number) => unknown;
  };
  private running = false;
  private again = false;
  private listeners = new Set<() => void>();

  constructor(options: PrintQueueOptions) {
    this.options = {
      now: () => new Date(),
      schedule: (run, ms) => setTimeout(run, ms),
      retryDelays: [2, 5, 15, 30, 60],
      timeoutMs: 8000,
      ...options,
    };
  }

  /** Stores a job and starts printing it. Returns once the job is stored, not printed. */
  async enqueue(
    printerId: string,
    kind: PrintJobKind,
    label: string,
    bytes: Uint8Array,
  ): Promise<PrintJob> {
    const job: PrintJob = {
      id: this.options.newId(),
      printerId,
      kind,
      label,
      data: toBase64(bytes),
      status: "pending",
      attempts: 0,
      nextAttemptAt: this.options.now().toISOString(),
      lastError: null,
      createdAt: this.options.now().toISOString(),
    };
    await this.options.store.add(job);
    this.changed();
    this.kick();
    return job;
  }

  /** Puts a failed job back in the queue. */
  async retry(jobId: string): Promise<void> {
    const job = await this.options.store.get(jobId);
    if (job?.status !== "failed") return;
    await this.options.store.update(jobId, {
      status: "pending",
      attempts: 0,
      nextAttemptAt: this.options.now().toISOString(),
      lastError: null,
    });
    this.changed();
    this.kick();
  }

  /** The most recent jobs, newest first, for a queue screen. */
  recentJobs(limit: number): Promise<PrintJob[]> {
    return this.options.store.recent(limit);
  }

  /** Called when jobs change, e.g. to refresh a queue screen. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Processes due jobs now. Safe to call often; only one pass runs at a time. */
  kick(): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    void this.process().finally(() => {
      this.running = false;
      if (this.again) {
        this.again = false;
        this.kick();
      }
    });
  }

  /** Resolves when the queue has nothing it can print right now (for tests and shutdown). */
  async idle(): Promise<void> {
    while (this.running)
      await new Promise((resolve) => this.options.schedule(() => resolve(undefined), 0));
  }

  private async process(): Promise<void> {
    const pending = await this.options.store.pending();
    const now = this.options.now().getTime();
    const heads = new Map<string, PrintJob>();
    for (const job of pending) if (!heads.has(job.printerId)) heads.set(job.printerId, job);

    let nextWake = Number.POSITIVE_INFINITY;
    for (const job of heads.values()) {
      const due = Date.parse(job.nextAttemptAt);
      if (due > now) {
        nextWake = Math.min(nextWake, due);
        continue;
      }
      const retryAt = await this.attempt(job);
      if (retryAt !== null) nextWake = Math.min(nextWake, retryAt);
      else this.again = true; // the next job for this printer can go now
    }
    if (Number.isFinite(nextWake)) {
      this.options.schedule(
        () => this.kick(),
        Math.max(0, nextWake - this.options.now().getTime()),
      );
    }
  }

  /** Sends one job. Returns when to retry it, or null when it is finished (done or failed). */
  private async attempt(job: PrintJob): Promise<number | null> {
    const attempts = job.attempts + 1;
    try {
      const printer = await this.options.printer(job.printerId);
      if (!printer) throw new Error("The printer was removed");
      if (!printer.enabled) throw new Error("The printer is turned off in Settings");
      if (!this.options.transport.supports(printer.connection.kind)) {
        throw new Error("This device can't use this printer");
      }
      await this.options.transport.send(
        printer.connection,
        fromBase64(job.data),
        this.options.timeoutMs,
      );
      await this.options.store.update(job.id, { status: "done", attempts, lastError: null });
      this.changed();
      return null;
    } catch (error) {
      const message = cleanPrintError(error);
      const delay = this.options.retryDelays[attempts - 1];
      if (delay === undefined) {
        await this.options.store.update(job.id, { status: "failed", attempts, lastError: message });
        this.changed();
        return null;
      }
      const retryAt = this.options.now().getTime() + delay * 1000;
      await this.options.store.update(job.id, {
        attempts,
        lastError: message,
        nextAttemptAt: new Date(retryAt).toISOString(),
      });
      this.changed();
      return retryAt;
    }
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

/** An in-memory job store, for tests and devices without storage. */
export class MemoryPrintJobStore implements PrintJobStore {
  private jobs: PrintJob[] = [];

  async add(job: PrintJob) {
    this.jobs.push({ ...job });
  }
  async update(id: string, changes: Partial<PrintJob>) {
    this.jobs = this.jobs.map((job) => (job.id === id ? { ...job, ...changes } : job));
  }
  async pending() {
    return this.jobs.filter((job) => job.status === "pending");
  }
  async recent(limit: number) {
    return [...this.jobs].reverse().slice(0, limit);
  }
  async get(id: string) {
    return this.jobs.find((job) => job.id === id);
  }
}
