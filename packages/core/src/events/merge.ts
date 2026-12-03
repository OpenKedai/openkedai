import type { EventEnvelope } from "./envelope";

type Ordered = Pick<EventEnvelope, "id" | "deviceId" | "deviceSeq">;

/**
 * Puts events from several devices into one order that every device and the hub agree on:
 *
 * - Each device's events keep that device's own order (`deviceSeq`), which stays right
 *   even if its clock jumps backwards.
 * - Devices are interleaved by event id (ULIDs sort by creation time): at each step, the
 *   device whose next event has the smallest id goes next.
 */
export function mergeByDevice<E extends Ordered>(events: readonly E[]): E[] {
  const queues = new Map<string, E[]>();
  for (const event of events) {
    const queue = queues.get(event.deviceId) ?? [];
    queue.push(event);
    queues.set(event.deviceId, queue);
  }
  const heads = [...queues.values()].map((queue) =>
    queue.sort((a, b) => a.deviceSeq - b.deviceSeq || compareIds(a.id, b.id)),
  );

  const merged: E[] = [];
  while (heads.length > 0) {
    let next = 0;
    for (let i = 1; i < heads.length; i++) {
      // biome-ignore lint/style/noNonNullAssertion: queues in `heads` are never empty
      if (compareIds(heads[i]![0]!.id, heads[next]![0]!.id) < 0) next = i;
    }
    // biome-ignore lint/style/noNonNullAssertion: `next` indexes a non-empty queue
    const queue = heads[next]!;
    merged.push(queue.shift() as E);
    if (queue.length === 0) heads.splice(next, 1);
  }
  return merged;
}

/** Drops repeated ids. Copies of an event are identical, so which one stays doesn't matter. */
export function uniqueById<E extends Pick<EventEnvelope, "id">>(events: readonly E[]): E[] {
  return [...new Map(events.map((event) => [event.id, event] as const)).values()];
}

/** Plain code-unit comparison, so the result never depends on the locale. Ids are unique here. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : 1;
}
