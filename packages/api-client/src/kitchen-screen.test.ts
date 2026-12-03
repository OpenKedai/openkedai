import { describe, expect, it } from "vitest";
import { KitchenScreen, type KitchenStatus } from "./kitchen-screen";
import type { FetchLike, SocketLike } from "./runtime";

function storage(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    map,
  };
}

const paired = {
  "openkedai.kds.device": JSON.stringify({
    tenantId: "shop-a",
    outletId: "kl1",
    deviceId: "kds-1",
    deviceToken: "k".repeat(43),
  }),
  "openkedai.kds.outbox": JSON.stringify([{ ticketId: "t1", event: { id: "e1" } }]),
};

/** A socket that never opens: these tests drive the screen with `refresh()`. */
const quietSocket = (): SocketLike => ({
  onopen: null,
  onmessage: null,
  onclose: null,
  onerror: null,
  send: () => undefined,
  close: () => undefined,
});

describe("a kitchen screen and the hub's API versions (ADR 0035)", () => {
  it("is outdated, not offline, when the hub no longer serves its version, and keeps unsent bumps", async () => {
    const statuses: KitchenStatus[] = [];
    const kept = storage(paired);
    const refuse: FetchLike = async () => ({
      ok: false,
      status: 426,
      json: async () => ({}),
      text: async () => JSON.stringify({ error: "Update the app.", update: "app" }),
    });
    const screen = new KitchenScreen({
      baseUrl: "http://hub",
      storage: kept,
      fetch: refuse,
      socket: quietSocket,
      onChange: (view) => statuses.push(view.status),
    });
    screen.start();
    await screen.refresh();
    expect(screen.state.status).toBe("outdated");
    expect(statuses.at(-1)).toBe("outdated");
    // The page loads again from the hub; what wasn't sent is still there for it.
    expect(kept.map.get("openkedai.kds.outbox")).toBe(paired["openkedai.kds.outbox"]);
    expect(kept.map.has("openkedai.kds.device")).toBe(true);
  });

  it("is offline when the hub can't be reached", async () => {
    const screen = new KitchenScreen({
      baseUrl: "http://hub",
      storage: storage(paired),
      fetch: async () => {
        throw new Error("down");
      },
      socket: quietSocket,
      onChange: () => undefined,
    });
    await screen.refresh();
    expect(screen.state.status).toBe("offline");
  });
});
