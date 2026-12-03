import { definePlugin, PLUGIN_API_VERSION, PluginHttpError, respond } from "@openkedai/plugin-sdk";
import { afterEach, describe, expect, it } from "vitest";
import dailyTally from "../../../../examples/plugins/daily-tally/index";
import { buildApp } from "../app";
import { setUpPlugins } from "./index";
import { memoryTenants, objectWith, saleMaker, tempDir } from "./kernel.testkit";
import type { RouteGuard } from "./routes";

const apps: ReturnType<typeof buildApp>[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

const routesPlugin = definePlugin({
  id: "routes",
  name: "Routes",
  version: "1.0.0",
  apiVersion: PLUGIN_API_VERSION,
  settings: [
    { key: "api_key", type: "text", label: "API key", secret: true },
    {
      key: "mode",
      type: "select",
      label: "Mode",
      options: [{ value: "a", label: "A" }],
      default: "a",
    },
  ],
  setup(api) {
    api.route({ method: "GET", path: "/", access: "public", handler: () => ({ hello: "world" }) });
    api.route({
      method: "GET",
      path: "/orders/:orderId",
      access: "public",
      handler: async (request, ctx) => ({
        orderId: request.params.orderId,
        events: (await ctx.events.forOrder(request.params.orderId ?? "")).length,
      }),
    });
    api.route({
      method: "POST",
      path: "/notes",
      access: "public",
      body: objectWith("note"),
      handler: (request) => respond(201, request.body, { "x-plugin": "routes" }),
    });
    api.route({ method: "DELETE", path: "/notes", access: "public", handler: () => undefined });
    api.route({
      method: "GET",
      path: "/teapot",
      access: "public",
      handler: () => {
        throw new PluginHttpError(418, "I'm a teapot");
      },
    });
    api.route({
      method: "GET",
      path: "/crash",
      access: "public",
      handler: () => {
        throw new Error("secret detail");
      },
    });
    api.route({ method: "GET", path: "/owner-only", handler: () => ({ ok: true }) });
  },
});

async function serve(
  options: {
    tenantIds?: string[];
    guard?: RouteGuard;
    plugins?: Parameters<typeof definePlugin>[0][];
  } = {},
) {
  const { space, tenants } = await memoryTenants(options.tenantIds);
  const app = buildApp({ logger: false });
  apps.push(app);
  app.addHook("onClose", () => space.close());
  const kernel = await setUpPlugins(app, {
    config: { pluginsDir: tempDir(), plugins: [], pluginsDisabled: [] },
    tenants: space,
    builtIn: options.plugins ?? [routesPlugin, dailyTally],
    ...(options.guard && { guard: options.guard }),
  });
  return { app, kernel, tenants };
}

const allowAll: RouteGuard = { resolveTenant: () => "t1", authorize: () => true };

describe("plugin routes", () => {
  it("answer under /api/ext/<plugin id> with params, bodies and statuses", async () => {
    const { app, tenants } = await serve();
    await tenants[0]?.events.append(saleMaker()());

    const root = await app.inject({ method: "GET", url: "/api/ext/routes" });
    expect(root.json()).toEqual({ hello: "world" });
    const order = await app.inject({ method: "GET", url: "/api/ext/routes/orders/o1" });
    expect(order.json()).toEqual({ orderId: "o1", events: 3 });

    const created = await app.inject({
      method: "POST",
      url: "/api/ext/routes/notes",
      payload: { note: "hi" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.headers["x-plugin"]).toBe("routes");
    expect(created.json()).toEqual({ note: "hi" });

    const invalid = await app.inject({ method: "POST", url: "/api/ext/routes/notes", payload: {} });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({
      error: "Invalid request body",
      issues: ["note: Expected note"],
    });

    expect((await app.inject({ method: "DELETE", url: "/api/ext/routes/notes" })).statusCode).toBe(
      204,
    );

    const teapot = await app.inject({ method: "GET", url: "/api/ext/routes/teapot" });
    expect([teapot.statusCode, teapot.json()]).toEqual([418, { error: "I'm a teapot" }]);

    const crash = await app.inject({ method: "GET", url: "/api/ext/routes/crash" });
    expect([crash.statusCode, crash.json()]).toEqual([
      500,
      { error: "The plugin failed to answer" },
    ]);

    const tally = await app.inject({
      method: "GET",
      url: "/api/ext/daily-tally/today?day=2026-10-27",
    });
    expect(tally.json()).toEqual({ day: "2026-10-27", orders: 0, sales: 0 });
    const badDay = await app.inject({
      method: "GET",
      url: "/api/ext/daily-tally/today?day=yesterday",
    });
    expect(badDay.statusCode).toBe(400);
  });

  it("let only public routes through until sign-in exists", async () => {
    const { app } = await serve();
    for (const url of [
      "/api/ext/routes/owner-only",
      "/api/plugins",
      "/api/plugins/extras",
      "/api/plugins/routes/settings",
    ]) {
      const response = await app.inject({ method: "GET", url });
      expect(response.statusCode, url).toBe(401);
    }
  });

  it("need exactly one tenant with the default guard", async () => {
    for (const tenantIds of [[], ["t1", "t2"]]) {
      const { app } = await serve({ tenantIds });
      const response = await app.inject({ method: "GET", url: "/api/ext/routes" });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "No shop is set up on this server yet" });
    }
  });

  it("answer 503 when the plugin isn't running for the tenant", async () => {
    const { app } = await serve({
      guard: { resolveTenant: () => "elsewhere", authorize: () => true },
    });
    expect((await app.inject({ method: "GET", url: "/api/ext/routes" })).statusCode).toBe(503);
  });
});

describe("kernel routes", () => {
  it("report status, POS items, settings and skipping, for an authorized caller", async () => {
    const { app } = await serve({ guard: allowAll });

    const status = await app.inject({ method: "GET", url: "/api/plugins" });
    expect(status.json().plugins.map((plugin: { id: string }) => plugin.id)).toEqual([
      "routes",
      "daily-tally",
    ]);

    const save = await app.inject({
      method: "PUT",
      url: "/api/plugins/routes/settings",
      payload: { api_key: "sk-123" },
    });
    expect(save.json()).toMatchObject({ values: { api_key: true, mode: "a" } });
    const read = await app.inject({ method: "GET", url: "/api/plugins/routes/settings" });
    expect(read.json().values).toEqual({ api_key: true, mode: "a" });
    expect(read.body).not.toContain("sk-123");

    const bad = await app.inject({
      method: "PUT",
      url: "/api/plugins/routes/settings",
      payload: { mode: "z" },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({
      error: "Invalid settings",
      problems: { mode: "Expected one of the options" },
    });
    const notObject = await app.inject({
      method: "PUT",
      url: "/api/plugins/routes/settings",
      payload: [1],
    });
    expect(notObject.statusCode).toBe(400);
    for (const method of ["GET", "PUT"] as const) {
      const missing = await app.inject({ method, url: "/api/plugins/nope/settings", payload: {} });
      expect(missing.statusCode).toBe(404);
    }

    await app.inject({
      method: "PUT",
      url: "/api/plugins/daily-tally/settings",
      payload: { feedback_url: "https://x.my" },
    });
    const extras = await app.inject({ method: "GET", url: "/api/plugins/extras" });
    expect(extras.json().receiptBlocks).toHaveLength(1);

    const skip = await app.inject({
      method: "POST",
      url: "/api/plugins/daily-tally/skip-failed-event",
    });
    expect(skip.json()).toEqual({ skipped: false });
  });
});
