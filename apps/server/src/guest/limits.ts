/**
 * Counts requests per key (an address, a table) in fixed windows, in memory (ADR 0028): no
 * outside service. Expired counts are swept as it goes, and it keeps at most `maxKeys`, so a
 * flood from many addresses can't grow it without end: when full, new keys are refused until
 * old windows end.
 */
export class RateLimiter {
  private readonly counts = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;
  private nextSweep = 0;

  constructor(
    limit: number,
    windowMs: number,
    { maxKeys = 20_000, now = Date.now }: { maxKeys?: number; now?: () => number } = {},
  ) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
    this.now = now;
  }

  /** Counts one request; false when the key is over its limit for this window. */
  take(key: string): boolean {
    const now = this.now();
    if (now >= this.nextSweep) this.sweep(now);
    const entry = this.counts.get(key);
    if (!entry || entry.resetAt <= now) {
      if (!entry && this.counts.size >= this.maxKeys) {
        this.sweep(now);
        if (this.counts.size >= this.maxKeys) return false;
      }
      this.counts.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= this.limit;
  }

  /** Whether the key has used up this window, without counting a request. */
  exhausted(key: string): boolean {
    const entry = this.counts.get(key);
    return entry !== undefined && entry.resetAt > this.now() && entry.count >= this.limit;
  }

  /** How many keys it holds, for tests. */
  get size(): number {
    return this.counts.size;
  }

  private sweep(now: number): void {
    for (const [key, entry] of this.counts) if (entry.resetAt <= now) this.counts.delete(key);
    this.nextSweep = now + this.windowMs;
  }
}

/** The limits QR ordering applies (ADR 0028). */
export type GuestLimiters = {
  /**
   * Menu and status reads per address: 300 a minute. Guests on a shop's Wi-Fi, or behind a
   * carrier's shared address, share one address, and each open page asks every 10 seconds.
   */
  reads: RateLimiter;
  /** Requests sent per address: 30 in 10 minutes (shared addresses again; tables have their own). */
  sendsByAddress: RateLimiter;
  /** Requests sent per table: 10 in 10 minutes. */
  sendsByTable: RateLimiter;
  /** Wrong codes per address: after 20 in 10 minutes, the address gets 429 for every call. */
  wrongCodes: RateLimiter;
};

export function guestLimiters(now?: () => number): GuestLimiters {
  const options = now ? { now } : {};
  return {
    reads: new RateLimiter(300, 60_000, options),
    sendsByAddress: new RateLimiter(30, 10 * 60_000, options),
    sendsByTable: new RateLimiter(10, 10 * 60_000, options),
    wrongCodes: new RateLimiter(20, 10 * 60_000, options),
  };
}
