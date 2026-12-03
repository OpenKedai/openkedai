import type { DisplayState, Timers } from "@openkedai/sync";
import { describe, expect, it } from "vitest";
import { HubDisplaySink } from "./display";
import type { DisplaySnapshot } from "./display-state";

/** Timers the test runs by hand. */
function fakeTimers() {
  const pending = new Map<number, { run: () => void; ms: number }>();
  let next = 0;
  const timers: Timers = {
    setTimeout: (run, ms) => {
      next += 1;
      pending.set(next, { run, ms });
      return next;
    },
    clearTimeout: (timer) => {
      pending.delete(timer as number);
    },
  };
  return {
    timers,
    pending,
    fire() {
      const all = [...pending.values()];
      pending.clear();
      for (const { run } of all) run();
    },
  };
}

/** A hub that answers each send when the test says, with `watching` displays. */
function fakeHub(watching = 1) {
  const sent: DisplayState[] = [];
  const waiting: { resolve: (reply: { watching: number }) => void; reject: (e: Error) => void }[] =
    [];
  const hub = {
    sent,
    watching,
    send: (state: DisplayState) => {
      sent.push(state);
      return new Promise<{ watching: number }>((resolve, reject) => {
        waiting.push({ resolve, reject });
      });
    },
    async answer() {
      await flush();
      waiting.shift()?.resolve({ watching: hub.watching });
      await flush();
    },
    async fail() {
      await flush();
      waiting.shift()?.reject(new Error("hub down"));
      await flush();
    },
  };
  return hub;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const order = (total: number): DisplaySnapshot => ({
  phase: "order",
  order: {
    lines: [{ id: "l1", name: "Milo", quantity: 1, options: [], amount: total }],
    subtotal: total,
    discountTotal: 0,
    serviceCharge: { rateBasisPoints: 0, amount: 0 },
    taxes: [],
    pricesIncludeTax: true,
    total,
  },
});

/** A sink that a display already watches. */
async function watched() {
  const clock = fakeTimers();
  const hub = fakeHub();
  const sink = new HubDisplaySink({ send: hub.send, timers: clock.timers, session: "s1" });
  sink.wake();
  await hub.answer();
  return { clock, hub, sink };
}

describe("the display publisher", () => {
  it("starts quiet: sends an idle state on a wake only, and no order until a display watches", async () => {
    const clock = fakeTimers();
    const hub = fakeHub(0);
    const sink = new HubDisplaySink({ send: hub.send, timers: clock.timers, session: "s1" });
    sink.publish(order(100));
    await flush();
    expect(hub.sent).toEqual([]);
    sink.wake();
    await flush();
    expect(hub.sent).toEqual([{ phase: "idle", session: "s1", seq: 1 }]);
    await hub.answer();
    sink.publish(order(200));
    await flush();
    expect(hub.sent).toHaveLength(1);
    expect(sink.isWatched).toBe(false);

    // A display pairs: the hub says so, the till wakes, learns it, and sends its order.
    hub.watching = 1;
    sink.wake();
    await flush();
    await hub.answer();
    expect(hub.sent.map((state) => state.phase)).toEqual(["idle", "idle", "order"]);
    expect(hub.sent[2]?.order?.total).toBe(200);
    expect(hub.sent.map((state) => state.seq)).toEqual([1, 2, 3]);
  });

  it("sends a burst of 20 states as at most 2 requests, the last the newest", async () => {
    const { hub, sink } = await watched();
    const before = hub.sent.length;
    for (let i = 1; i <= 20; i++) sink.publish(order(i * 100));
    await flush();
    await hub.answer();
    await hub.answer();
    const burst = hub.sent.slice(before);
    expect(burst.length).toBeLessThanOrEqual(2);
    expect(burst.at(-1)?.order?.total).toBe(2000);
  });

  it("doesn't send a state equal to the last one, unless woken", async () => {
    const { hub, sink } = await watched();
    sink.publish(order(100));
    await flush();
    await hub.answer();
    const count = hub.sent.length;
    sink.publish(order(100));
    await flush();
    expect(hub.sent).toHaveLength(count);
    sink.wake();
    await flush();
    expect(hub.sent).toHaveLength(count + 1);
  });

  it("never throws to the caller, retries a failure once after 2 s, then waits", async () => {
    const clock = fakeTimers();
    const sink = new HubDisplaySink({
      send: () => {
        throw new Error("sync throw");
      },
      timers: clock.timers,
      session: "s1",
    });
    expect(() => sink.wake()).not.toThrow();
    await flush();

    const { hub, sink: watchedSink, clock: timers } = await watched();
    watchedSink.publish(order(300));
    await flush();
    await hub.fail();
    expect([...timers.pending.values()].map((timer) => timer.ms)).toEqual([2000]);
    const count = hub.sent.length;
    timers.fire();
    await flush();
    expect(hub.sent).toHaveLength(count + 1);
    expect(hub.sent.at(-1)?.order?.total).toBe(300);
    await hub.fail();
    expect(timers.pending.size).toBe(0);
    // The next publish tries again.
    watchedSink.publish(order(400));
    await flush();
    expect(hub.sent.at(-1)?.order?.total).toBe(400);
    await hub.answer();
  });

  it("goes quiet when the hub says no display watches any more", async () => {
    const { hub, sink } = await watched();
    hub.watching = 0;
    sink.publish(order(100));
    await flush();
    await hub.answer();
    const count = hub.sent.length;
    sink.publish(order(200));
    await flush();
    expect(hub.sent).toHaveLength(count);
    expect(sink.isWatched).toBe(false);
  });
});
