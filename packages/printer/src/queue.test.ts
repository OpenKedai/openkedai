import { PROFILE_80MM } from "@openkedai/escpos";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromBase64, toBase64 } from "./base64";
import { MemoryPrintJobStore, PrintQueue } from "./queue";
import type { PrinterConfig, PrinterConnection, PrinterTransport } from "./types";

const printers: Record<string, PrinterConfig> = {
  counter: {
    id: "counter",
    name: "Counter",
    connection: { kind: "network", host: "192.168.1.50", port: 9100 },
    profile: PROFILE_80MM,
    roles: ["receipt"],
    enabled: true,
  },
  kitchen: {
    id: "kitchen",
    name: "Kitchen",
    connection: { kind: "network", host: "192.168.1.51", port: 9100 },
    profile: PROFILE_80MM,
    roles: ["kitchen"],
    enabled: true,
  },
  off: {
    id: "off",
    name: "Off",
    connection: { kind: "network", host: "x", port: 9100 },
    profile: PROFILE_80MM,
    roles: [],
    enabled: false,
  },
  sunmi: {
    id: "sunmi",
    name: "Built-in",
    connection: { kind: "sunmi" },
    profile: PROFILE_80MM,
    roles: [],
    enabled: true,
  },
};

class FakeTransport implements PrinterTransport {
  sent: { host: string; text: string }[] = [];
  offline = new Set<string>();
  supports(kind: PrinterConnection["kind"]) {
    return kind === "network";
  }
  async send(connection: PrinterConnection, bytes: Uint8Array) {
    const host = connection.kind === "network" ? connection.host : "sunmi";
    if (this.offline.has(host)) {
      // As a native module's rejection arrives through Expo.
      throw new Error(
        `Call to function 'OpenKedaiPrinter.sendTcp' has been rejected.\n→ Caused by: connect ETIMEDOUT ${host}:9100`,
      );
    }
    this.sent.push({ host, text: new TextDecoder().decode(bytes) });
  }
}

let transport: FakeTransport;
let store: MemoryPrintJobStore;
let queue: PrintQueue;
let ids = 0;
const bytes = (text: string) => new TextEncoder().encode(text);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-10-27T04:30:00Z") });
  transport = new FakeTransport();
  store = new MemoryPrintJobStore();
  queue = new PrintQueue({
    store,
    transport,
    printer: async (id) => printers[id],
    newId: () => `job-${++ids}`,
    retryDelays: [2, 5],
  });
});
afterEach(() => vi.useRealTimers());

async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
  await queue.idle();
}

describe("PrintQueue", () => {
  it("prints jobs in order for each printer", async () => {
    await queue.enqueue("kitchen", "kitchen", "Table 1", bytes("first"));
    await queue.enqueue("kitchen", "kitchen", "Table 2", bytes("second"));
    await queue.enqueue("counter", "receipt", "Receipt", bytes("receipt"));
    await settle();
    expect(transport.sent.filter((s) => s.host === "192.168.1.51").map((s) => s.text)).toEqual([
      "first",
      "second",
    ]);
    expect(transport.sent.map((s) => s.text)).toContain("receipt");
    expect((await queue.recentJobs(10)).every((job) => job.status === "done")).toBe(true);
  });

  it("returns before printing, retries an offline printer, then marks the job failed", async () => {
    transport.offline.add("192.168.1.51");
    const changes = vi.fn();
    const unsubscribe = queue.subscribe(changes);
    const job = await queue.enqueue("kitchen", "kitchen", "Table 1", bytes("ticket"));
    expect(job.status).toBe("pending");
    await settle();
    expect(await store.get(job.id)).toMatchObject({
      status: "pending",
      attempts: 1,
      lastError: "connect ETIMEDOUT 192.168.1.51:9100",
    });

    await settle(2000);
    expect(await store.get(job.id)).toMatchObject({ status: "pending", attempts: 2 });
    await settle(5000);
    expect(await store.get(job.id)).toMatchObject({ status: "failed", attempts: 3 });
    expect(changes).toHaveBeenCalled();
    unsubscribe();

    transport.offline.clear();
    await queue.retry(job.id);
    await settle();
    expect(await store.get(job.id)).toMatchObject({ status: "done", attempts: 1, lastError: null });
    expect(transport.sent.map((s) => s.text)).toEqual(["ticket"]);
    await queue.retry(job.id); // not failed: nothing happens
    await queue.retry("missing");
  });

  it("keeps a later ticket behind an earlier one that is retrying, without blocking other printers", async () => {
    transport.offline.add("192.168.1.51");
    await queue.enqueue("kitchen", "kitchen", "Table 1", bytes("first"));
    await queue.enqueue("kitchen", "kitchen", "Table 2", bytes("second"));
    await queue.enqueue("counter", "receipt", "Receipt", bytes("receipt"));
    await settle();
    expect(transport.sent.map((s) => s.text)).toEqual(["receipt"]);
    transport.offline.clear();
    await settle(2000);
    expect(transport.sent.map((s) => s.text)).toEqual(["receipt", "first", "second"]);
  });

  it("explains why a job can't print", async () => {
    const queueNoRetry = new PrintQueue({
      store,
      transport,
      printer: async (id) => printers[id],
      newId: () => `x-${++ids}`,
      retryDelays: [],
    });
    const missing = await queueNoRetry.enqueue("gone", "test", "Test", bytes("x"));
    const off = await queueNoRetry.enqueue("off", "test", "Test", bytes("x"));
    const sunmi = await queueNoRetry.enqueue("sunmi", "test", "Test", bytes("x"));
    await vi.advanceTimersByTimeAsync(0);
    await queueNoRetry.idle();
    expect((await store.get(missing.id))?.lastError).toBe("The printer was removed");
    expect((await store.get(off.id))?.lastError).toBe("The printer is turned off in Settings");
    expect((await store.get(sunmi.id))?.lastError).toBe("This device can't use this printer");
  });
});

describe("base64", () => {
  it("round-trips any bytes", () => {
    for (const length of [0, 1, 2, 3, 4, 255]) {
      const data = Uint8Array.from({ length }, (_, i) => (i * 37) & 0xff);
      expect(fromBase64(toBase64(data))).toEqual(data);
    }
    expect(toBase64(new TextEncoder().encode("Kopi"))).toBe("S29waQ==");
    expect(() => fromBase64("@@@@")).toThrow();
  });
});
