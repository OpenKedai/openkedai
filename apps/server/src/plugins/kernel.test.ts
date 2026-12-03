import { definePlugin, PLUGIN_API_VERSION, type PluginEvent } from "@openkedai/plugin-sdk";
import { afterEach, describe, expect, it } from "vitest";
import dailyTally from "../../../../examples/plugins/daily-tally/index";
import { PluginKernel } from "./kernel";
import { memoryTenants, objectWith, quietLog, saleMaker } from "./kernel.testkit";

const kernels: PluginKernel[] = [];
afterEach(async () => {
  for (const kernel of kernels.splice(0)) await kernel.stop();
});

function kernelFor(
  plugins: ConstructorParameters<typeof PluginKernel>[0]["plugins"],
  tenants: Awaited<ReturnType<typeof memoryTenants>>["space"],
  extra: Partial<ConstructorParameters<typeof PluginKernel>[0]> = {},
) {
  const kernel = new PluginKernel({ plugins, tenants, log: quietLog, backoff: () => 5, ...extra });
  kernels.push(kernel);
  return kernel;
}

/** Records every event it is given. */
function recorder(id = "recorder", patterns: string | string[] = "*") {
  const seen: PluginEvent[] = [];
  const plugin = definePlugin({
    id,
    name: "Recorder",
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    setup(api) {
      api.onEvent(patterns, (event) => {
        seen.push(event);
      });
    },
  });
  return { plugin, seen };
}

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(check()).toBe(true);
};

describe("PluginKernel", () => {
  it("feeds stored events to the example plugin and serves its tally", async () => {
    const { space, tenants } = await memoryTenants();
    const kernel = kernelFor([dailyTally], space);
    await kernel.start();
    const sale = saleMaker();
    await tenants[0]?.events.append([...sale(1290), ...sale(500)]);
    kernel.notify("t1");
    await kernel.settled("t1");

    const ctx = kernel.context("t1", "daily-tally");
    expect(ctx?.storage.get("SELECT * FROM tally")).toEqual({
      day: "2026-10-27",
      orders: 2,
      sales: 1790,
    });
    expect(kernel.status("t1")).toEqual([
      expect.objectContaining({
        id: "daily-tally",
        state: "running",
        tenants: [
          expect.objectContaining({
            tenantId: "t1",
            state: "running",
            events: expect.objectContaining({ state: "idle", failures: 0 }),
          }),
        ],
      }),
    ]);
  });

  it("catches up after a restart without handling events twice", async () => {
    const { space, tenants } = await memoryTenants();
    const sale = saleMaker();
    const first = kernelFor([dailyTally], space);
    await first.start();
    await tenants[0]?.events.append(sale());
    first.notify("t1");
    await first.settled("t1");
    await first.stop();

    // Stored while the plugin was stopped.
    await tenants[0]?.events.append([...sale(), ...sale()]);
    const second = kernelFor([dailyTally], space);
    await second.start();
    await second.settled("t1");
    expect(second.context("t1", "daily-tally")?.storage.get("SELECT orders FROM tally")).toEqual({
      orders: 3,
    });
  });

  it("emits plugin events with their own sequence, and delivers them to handlers", async () => {
    const { space, tenants } = await memoryTenants();
    const { plugin: watcher, seen } = recorder("watcher", "ext.daily-tally.*");
    const kernel = kernelFor([dailyTally, watcher], space, {
      env: { OPENKEDAI_PLUGIN_DAILY_TALLY_MILESTONE_EVERY: "2" },
    });
    await kernel.start();
    const sale = saleMaker();
    await tenants[0]?.events.append([...sale(), ...sale(), ...sale(), ...sale()]);
    kernel.notify("t1");
    await waitFor(() => seen.length === 2);
    expect(
      seen.map((event) => [event.type, event.deviceId, event.deviceSeq, event.payload]),
    ).toEqual([
      ["ext.daily-tally.milestone", "plugin:daily-tally", 1, { day: "2026-10-27", orders: 2 }],
      ["ext.daily-tally.milestone", "plugin:daily-tally", 2, { day: "2026-10-27", orders: 4 }],
    ]);
    expect(seen[0]).toMatchObject({
      tenantId: "t1",
      outletId: "kl1",
      staffId: "plugin:daily-tally",
    });
  });

  it("checks emitted events against the declared schema", async () => {
    const { space, tenants } = await memoryTenants();
    const plugin = definePlugin({
      id: "strict",
      name: "Strict",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      setup(api) {
        api.defineEvent("noted", objectWith("note"));
      },
    });
    const kernel = kernelFor([plugin], space);
    await kernel.start();
    const ctx = kernel.context("t1", "strict");
    await expect(ctx?.emit("noted", {})).rejects.toThrow(/Expected note/);
    await expect(ctx?.emit("other", { note: "x" })).rejects.toThrow(/isn't defined/);
    const event = await ctx?.emit("noted", { note: "x" }, { outletId: "kl2" });
    expect(event).toMatchObject({ type: "ext.strict.noted", outletId: "kl2", deviceSeq: 1 });
    expect(await ctx?.events.get(event?.id ?? "")).toEqual(event);
    expect(await tenants[0]?.events.lastDeviceSeq("plugin:strict")).toBe(1);

    const sale = saleMaker()();
    await tenants[0]?.events.append(sale);
    expect(await ctx?.events.forOrder("o1")).toHaveLength(3);
  });

  it("retries a failing handler without holding up other plugins, then recovers", async () => {
    const { space, tenants } = await memoryTenants();
    let attempts = 0;
    const flaky = definePlugin({
      id: "flaky",
      name: "Flaky",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      setup(api) {
        api.onEvent("order.closed", () => {
          attempts += 1;
          if (attempts < 3) throw new Error("accounting server is down");
        });
      },
    });
    const { plugin: steady, seen } = recorder("steady", "order.closed");
    const kernel = kernelFor([flaky, steady], space);
    await kernel.start();
    await tenants[0]?.events.append(saleMaker()());
    kernel.notify("t1");
    await kernel.settled("t1");

    expect(seen).toHaveLength(1);
    const failing = kernel.status("t1")[0];
    expect(failing).toMatchObject({
      tenants: [
        { events: { state: "failing", failures: 1, lastError: "accounting server is down" } },
      ],
    });
    await waitFor(() => attempts === 3);
    await waitFor(() => kernel.status("t1")[0]?.state === "running");
    await kernel.settled("t1");
    expect(kernel.status("t1")[0]).toMatchObject({
      tenants: [{ events: { state: "idle", failures: 0 } }],
    });
  });

  it("keeps a failed event's earlier batch-mates handled, and can skip the failing event", async () => {
    const { space, tenants } = await memoryTenants();
    const handled: string[] = [];
    const stubborn = definePlugin({
      id: "stubborn",
      name: "Stubborn",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      setup(api) {
        api.onEvent("order.*", (event) => {
          if (event.type === "order.closed" && event.orderId === "o1") throw new Error("no");
          handled.push(`${event.orderId}:${event.type}`);
        });
      },
    });
    const kernel = kernelFor([stubborn], space, { backoff: () => 60_000 });
    await kernel.start();
    const sale = saleMaker();
    await tenants[0]?.events.append([...sale(), ...sale()]);
    kernel.notify("t1");
    await kernel.settled("t1");
    expect(handled).toEqual(["o1:order.opened", "o1:order.payment_recorded"]);
    expect(kernel.status("t1")[0]).toMatchObject({ tenants: [{ events: { cursor: 2 } }] });

    expect(await kernel.skipFailedEvent("t1", "stubborn")).toBe(true);
    await kernel.settled("t1");
    expect(handled.slice(2)).toEqual([
      "o2:order.opened",
      "o2:order.payment_recorded",
      "o2:order.closed",
    ]);
    expect(await kernel.skipFailedEvent("t1", "stubborn")).toBe(false);
    expect(await kernel.skipFailedEvent("t1", "nope")).toBe(false);
  });

  it("reports plugins whose setup or tenant start fails, and runs the rest", async () => {
    const { space } = await memoryTenants(["t1", "t2"]);
    const broken = definePlugin({
      id: "broken",
      name: "Broken",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      setup() {
        throw new Error("missing API key");
      },
    });
    const picky = definePlugin({
      id: "picky",
      name: "Picky",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      setup(api) {
        api.onTenantStart((ctx) => {
          if (ctx.tenantId === "t2") throw new Error("not for t2");
        });
      },
    });
    const kernel = kernelFor([broken, picky, dailyTally], space, {
      problems: [{ source: "/data/plugins/odd.js", problem: "Not a valid plugin" }],
    });
    await kernel.start();
    await kernel.start(); // idempotent
    const status = kernel.status();
    expect(status).toEqual([
      expect.objectContaining({
        id: "broken",
        state: "failed",
        problem: "setup failed: missing API key",
        tenants: [],
      }),
      expect.objectContaining({
        id: "picky",
        state: "running",
        tenants: [
          { tenantId: "t1", state: "running" },
          { tenantId: "t2", state: "failed", problem: "start failed: not for t2" },
        ],
      }),
      expect.objectContaining({ id: "daily-tally", state: "running" }),
      { source: "/data/plugins/odd.js", state: "not loaded", problem: "Not a valid plugin" },
    ]);
    expect(kernel.context("t2", "picky")).toBeUndefined();
    expect(kernel.runtimes().map((runtime) => runtime.definition.id)).toEqual([
      "picky",
      "daily-tally",
    ]);
  });

  it("starts plugins for tenants added later", async () => {
    const { space, tenants } = await memoryTenants(["t1", "t2"]);
    const later = tenants.pop();
    const kernel = kernelFor([dailyTally], space);
    await kernel.start();
    expect(kernel.context("t2", "daily-tally")).toBeUndefined();
    if (later) tenants.push(later);
    await kernel.refreshTenants();
    expect(kernel.context("t2", "daily-tally")).toBeDefined();
  });

  it("serves POS items from settings, and saves settings", async () => {
    const { space } = await memoryTenants();
    const kernel = kernelFor([dailyTally], space);
    await kernel.start();
    expect(kernel.extras("t1")).toEqual({ tenders: [], receiptBlocks: [], orderFields: [] });

    expect(kernel.saveSettings("t1", "daily-tally", { feedback_url: 42 })).toEqual({
      problems: { feedback_url: "Expected text" },
    });
    expect(
      kernel.saveSettings("t1", "daily-tally", { feedback_url: "https://x.my/{receiptNumber}" }),
    ).toEqual({
      saved: true,
    });
    expect(kernel.extras("t1").receiptBlocks).toEqual([
      {
        id: "daily-tally:feedback",
        text: { en: "Tell us how we did", ms: "Beri maklum balas" },
        qr: "https://x.my/{receiptNumber}",
      },
    ]);
    expect(kernel.settingsOf("t1", "daily-tally")?.values).toEqual({
      feedback_url: "https://x.my/{receiptNumber}",
      milestone_every: 100,
    });
    kernel.saveSettings("t1", "daily-tally", { feedback_url: null });
    expect(kernel.extras("t1").receiptBlocks).toEqual([]);
    expect(kernel.saveSettings("t1", "nope", {})).toBeUndefined();
    expect(kernel.settingsOf("t9", "daily-tally")).toBeUndefined();
  });

  it("ignores POS items that are invalid or throw", async () => {
    const { space } = await memoryTenants();
    const make = (id: string, contributes: () => unknown) =>
      definePlugin({
        id,
        name: id,
        version: "1.0.0",
        apiVersion: PLUGIN_API_VERSION,
        contributes: contributes as () => never,
      });
    const good = definePlugin({
      id: "grab",
      name: "Grab",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      contributes: { tenders: [{ id: "grabpay", name: "GrabPay", method: "ewallet" }] },
    });
    const kernel = kernelFor(
      [
        make("invalid", () => ({ tenders: [{ id: "cash", name: "Cash", method: "cash" }] })),
        make("throws", () => {
          throw new Error("boom");
        }),
        good,
      ],
      space,
    );
    await kernel.start();
    expect(kernel.extras("t1").tenders).toEqual([
      { id: "grab:grabpay", name: "GrabPay", method: "ewallet", reference: "none", last4: "none" },
    ]);
  });
});
