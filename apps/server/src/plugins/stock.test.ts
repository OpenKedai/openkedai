import { createEventFactory } from "@openkedai/events";
import { definePlugin, PLUGIN_API_VERSION, type PluginEvent } from "@openkedai/plugin-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { PluginKernel } from "./kernel";
import { memoryTenants, quietLog } from "./kernel.testkit";

const kernels: PluginKernel[] = [];
afterEach(async () => {
  for (const kernel of kernels.splice(0)) await kernel.stop();
});

describe("plugins and stock (ADR 0040)", () => {
  it("see stock events in their feed and read levels through ctx.stock, never costs", async () => {
    expect(PLUGIN_API_VERSION).toBe(3);
    const seen: PluginEvent[] = [];
    const plugin = definePlugin({
      id: "reorder",
      name: "Reorder",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
      setup(api) {
        api.onEvent("stock.*", (event) => {
          seen.push(event);
        });
      },
    });
    const { space, tenants } = await memoryTenants();
    const kernel = new PluginKernel({ plugins: [plugin], tenants: space, log: quietLog });
    kernels.push(kernel);
    await kernel.start();
    let seq = 0;
    const create = createEventFactory({
      tenantId: "t1",
      outletId: "kl1",
      deviceId: "dev-1",
      nextDeviceSeq: () => ++seq,
    });
    await tenants[0]?.events.append([
      create(
        "stock.received",
        {
          movementId: "m1",
          lines: [
            { productId: "tee", quantity: 12_000 },
            { productId: "rice", quantity: 2500 },
          ],
        },
        { staffId: "s1" },
      ),
      create(
        "stock.adjusted",
        { movementId: "m2", lines: [{ productId: "tee", delta: -2000 }], reason: "damaged" },
        { staffId: "s1" },
      ),
    ]);
    kernel.notify("t1");
    await kernel.settled("t1");
    expect(seen.map((event) => event.type)).toEqual(["stock.received", "stock.adjusted"]);

    const ctx = kernel.context("t1", "reorder");
    const all = await ctx?.stock.onHand();
    expect(all).toEqual([
      { outletId: "kl1", productId: "rice", onHand: 2500 },
      { outletId: "kl1", productId: "tee", onHand: 10_000 },
    ]);
    expect(await ctx?.stock.onHand(["tee"])).toEqual([
      { outletId: "kl1", productId: "tee", onHand: 10_000 },
    ]);
    expect(JSON.stringify(all)).not.toMatch(/cost/i);
    // Read only: there is nothing to write stock with.
    expect(Object.keys(ctx?.stock ?? {})).toEqual(["onHand"]);
  });
});
