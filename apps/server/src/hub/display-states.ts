import type { DisplayState } from "@openkedai/sync";

/**
 * The newest display state of each till (ADR 0041), in memory only: a display state is not a
 * record, and a hub restart forgets them (the tills send theirs again when they reconnect).
 * One entry per till that ever sent one, each the parsed value of a body of at most 64 KB, so
 * memory is bounded by the shop's tills; a till's entry goes when it is removed.
 */
export class DisplayStates {
  private readonly shops = new Map<
    string,
    Map<string, { state: DisplayState; receivedAt: number }>
  >();

  /**
   * Keeps `state` as the till's newest, unless it is from the same app session with a `seq` no
   * higher than the one kept (a late request overtaken by a newer one). Returns whether kept.
   */
  put(tenantId: string, registerId: string, state: DisplayState, now: number): boolean {
    const shop = this.shops.get(tenantId) ?? new Map();
    const kept = shop.get(registerId);
    if (kept && kept.state.session === state.session && state.seq <= kept.state.seq) return false;
    shop.set(registerId, { state, receivedAt: now });
    this.shops.set(tenantId, shop);
    return true;
  }

  get(
    tenantId: string,
    registerId: string,
  ): { state: DisplayState; receivedAt: number } | undefined {
    return this.shops.get(tenantId)?.get(registerId);
  }

  /** Forgets a till's state (it was removed). */
  drop(tenantId: string, registerId: string): void {
    this.shops.get(tenantId)?.delete(registerId);
  }

  /** How many tills have a state kept, for the resource budget's look at memory. */
  size(): number {
    let count = 0;
    for (const shop of this.shops.values()) count += shop.size;
    return count;
  }
}
