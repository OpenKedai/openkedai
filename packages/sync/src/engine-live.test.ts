import { exportCatalogRows } from "@openkedai/db";
import { openDatabase } from "@openkedai/db/better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { type HubApi, SyncEngine } from "./engine";
import type { LiveServerMessage } from "./protocol";

/** A hub that answers every sync with nothing new, and lets the test speak on the live socket. */
async function fakeHub() {
  const open = await openDatabase(":memory:");
  const rows = await exportCatalogRows(open.db, "t1");
  let speak: ((message: LiveServerMessage) => void) | undefined;
  const calls = { catalog: 0 };
  const api: HubApi = {
    pushEvents: async () => ({ inserted: 0, duplicates: 0, rejected: [], cursor: 0 }),
    pullEvents: async () => ({ events: [], cursor: 0, more: false }),
    catalog: async () => {
      calls.catalog += 1;
      return { revision: 1, rows };
    },
    pushCatalog: async () => ({ revision: 1, applied: 0, stale: [] }),
    extras: async () => ({ items: [] }) as never,
    live: (handlers) => {
      speak = handlers.onMessage;
      return { close: () => undefined };
    },
  };
  return {
    open,
    api,
    calls,
    say: (message: LiveServerMessage) => speak?.(message),
  };
}

describe("the engine's live notices", () => {
  let stop: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await stop?.();
  });

  it("passes a display notice on and doesn't take it for a catalog notice", async () => {
    const hub = await fakeHub();
    let displays = 0;
    const engine = new SyncEngine({
      db: hub.open.db,
      events: hub.open.events,
      tenantId: "t1",
      deviceId: "d1",
      api: hub.api,
      onDisplay: () => {
        displays += 1;
      },
    });
    stop = async () => {
      await engine.stop();
      hub.open.close();
    };
    engine.start();
    await engine.settled();
    // The live connection opening asks for the state too (the hub may have restarted).
    hub.say({ type: "ready" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await engine.settled();
    expect(displays).toBe(1);
    const before = hub.calls.catalog;

    hub.say({ type: "display" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await engine.settled();

    expect(hub.calls.catalog).toBe(before);
    expect(displays).toBe(2);
  });
});
