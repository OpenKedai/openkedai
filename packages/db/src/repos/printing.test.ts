import { PROFILE_58MM, PROFILE_80MM } from "@openkedai/escpos";
import { type PrinterTransport, PrintQueue } from "@openkedai/printer";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type OpenDatabase, openDatabase } from "../sqlite/better-sqlite3";
import {
  createPrintJobStore,
  deletePrinter,
  getPrinter,
  listPrinters,
  savePrinter,
} from "./printing";

const scope = { tenantId: "t1", outletId: "kl1", deviceId: "dev-1" };
let open: OpenDatabase;

beforeEach(async () => {
  open = await openDatabase(":memory:");
});
afterEach(() => open.close());

describe("printers", () => {
  it("saves, lists, updates and deletes this device's printers", async () => {
    const id = await savePrinter(open.db, scope, {
      name: "Kitchen",
      connection: { kind: "network", host: "192.168.1.51", port: 9100 },
      profile: PROFILE_80MM,
      roles: ["kitchen"],
      enabled: true,
    });
    await savePrinter(
      open.db,
      { ...scope, deviceId: "dev-2" },
      {
        name: "Other",
        connection: { kind: "sunmi" },
        profile: PROFILE_58MM,
        roles: [],
        enabled: true,
      },
    );
    expect(await listPrinters(open.db, scope)).toEqual([
      {
        id,
        name: "Kitchen",
        connection: { kind: "network", host: "192.168.1.51", port: 9100 },
        profile: PROFILE_80MM,
        roles: ["kitchen"],
        enabled: true,
      },
    ]);
    await savePrinter(open.db, scope, {
      id,
      name: "Kitchen",
      connection: { kind: "network", host: "192.168.1.52", port: 9100 },
      profile: PROFILE_58MM,
      roles: ["kitchen", "receipt"],
      enabled: false,
    });
    expect(await getPrinter(open.db, id)).toMatchObject({
      connection: { host: "192.168.1.52" },
      profile: { columns: 32 },
      enabled: false,
    });
    await deletePrinter(open.db, id);
    expect(await getPrinter(open.db, id)).toBeUndefined();
  });
});

describe("print job store", () => {
  it("keeps the queue's jobs across a restart and prunes old finished ones", async () => {
    const store = createPrintJobStore(open.db, scope);
    const printerId = await savePrinter(open.db, scope, {
      name: "Counter",
      connection: { kind: "network", host: "10.0.0.9", port: 9100 },
      profile: PROFILE_80MM,
      roles: ["receipt"],
      enabled: true,
    });
    const sent: string[] = [];
    let online = false;
    const transport: PrinterTransport = {
      supports: () => true,
      send: async (_connection, bytes) => {
        if (!online) throw new Error("offline");
        sent.push(new TextDecoder().decode(bytes));
      },
    };
    let n = 0;
    const options = {
      store,
      transport,
      printer: (id: string) => getPrinter(open.db, id),
      newId: () => `job-${++n}`,
      retryDelays: [],
    };
    const first = new PrintQueue(options);
    const job = await first.enqueue(
      printerId,
      "receipt",
      "Receipt K1-T1-0001",
      new TextEncoder().encode("hello"),
    );
    await first.idle();
    await new Promise((resolve) => setTimeout(resolve, 10));
    await first.idle();
    expect(await store.get(job.id)).toMatchObject({
      status: "failed",
      lastError: "offline",
      label: "Receipt K1-T1-0001",
    });

    // A new queue (after a restart) sees the job and can retry it.
    online = true;
    const second = new PrintQueue(options);
    await second.retry(job.id);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await second.idle();
    expect(sent).toEqual(["hello"]);
    expect(await store.pending()).toEqual([]);
    expect((await store.recent(5)).map((j) => j.status)).toEqual(["done"]);

    await createPrintJobStore(open.db, scope, -1).prune();
    expect(await store.recent(5)).toEqual([]);
  });
});
