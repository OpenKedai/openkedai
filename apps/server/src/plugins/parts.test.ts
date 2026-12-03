import { join } from "node:path";
import { definePlugin, PLUGIN_API_VERSION, type SettingField } from "@openkedai/plugin-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JobRunner, nextRunAt } from "./jobs";
import { tempDir } from "./kernel.testkit";
import { matches, setUpPlugin } from "./registry";
import { check, checkSettings, envName, resolveSettings, visibleSettings } from "./settings";
import { openPluginDatabase } from "./storage";

const fields: SettingField[] = [
  { key: "url", type: "text", label: "URL", required: true, maxLength: 10 },
  { key: "token", type: "text", label: "Token", secret: true },
  { key: "count", type: "number", label: "Count", default: 5, min: 1, max: 9, integer: true },
  { key: "on", type: "boolean", label: "On", default: false },
  { key: "mode", type: "select", label: "Mode", options: [{ value: "a", label: "A" }] },
];

describe("settings", () => {
  it("take saved values, then environment variables, then defaults", () => {
    const env = {
      OPENKEDAI_PLUGIN_MY_PLUGIN_URL: "https://env",
      OPENKEDAI_PLUGIN_MY_PLUGIN_COUNT: "7",
      OPENKEDAI_PLUGIN_MY_PLUGIN_ON: "yes",
      OPENKEDAI_PLUGIN_MY_PLUGIN_MODE: "z",
    };
    expect(resolveSettings("my-plugin", fields, { url: "https://s" }, env)).toEqual({
      url: "https://s",
      token: undefined,
      count: 7,
      on: true,
      mode: undefined,
    });
    // Invalid saved or environment values fall through.
    expect(
      resolveSettings(
        "my-plugin",
        fields,
        { count: 99 },
        { OPENKEDAI_PLUGIN_MY_PLUGIN_COUNT: "x", OPENKEDAI_PLUGIN_MY_PLUGIN_ON: "maybe" },
      ),
    ).toMatchObject({ count: 5, on: false });
    expect(
      resolveSettings(
        "p",
        fields,
        {},
        { OPENKEDAI_PLUGIN_P_ON: "off", OPENKEDAI_PLUGIN_P_COUNT: " " },
      ),
    ).toMatchObject({
      on: false,
      count: 5,
    });
    expect(envName("acme-loyalty", "api_key")).toBe("OPENKEDAI_PLUGIN_ACME_LOYALTY_API_KEY");
  });

  it("check each type of field", () => {
    const [url, , count, on, mode] = fields as [
      SettingField,
      SettingField,
      SettingField,
      SettingField,
      SettingField,
    ];
    expect([check(url, 1), check(url, " "), check(url, "x".repeat(11)), check(url, "ok")]).toEqual([
      "Expected text",
      "Required",
      "At most 10 characters",
      null,
    ]);
    expect([
      check(count, "1"),
      check(count, 1.5),
      check(count, 0),
      check(count, 10),
      check(count, 3),
    ]).toEqual(["Expected a number", "Expected a whole number", "At least 1", "At most 9", null]);
    expect([check(on, "true"), check(on, true), check(mode, "b"), check(mode, "a")]).toEqual([
      "Expected true or false",
      null,
      "Expected one of the options",
      null,
    ]);
    expect(check({ key: "n", type: "number", label: "N" }, Number.NaN)).toBe("Expected a number");
  });

  it("check values to save and hide secrets", () => {
    expect(checkSettings(fields, { url: "ok", token: null })).toEqual({
      values: { url: "ok", token: null },
    });
    expect(checkSettings(fields, { nope: 1, count: 0 })).toEqual({
      problems: { nope: "Unknown setting", count: "At least 1" },
    });
    expect(visibleSettings(fields, { url: "u", token: "secret", count: 2 })).toEqual({
      url: "u",
      token: true,
      count: 2,
      on: undefined,
      mode: undefined,
    });
  });
});

describe("plugin database", () => {
  it("keeps the plugin's tables, key-values, cursor and settings across opens", () => {
    const path = join(tempDir(), "p.sqlite");
    const first = openPluginDatabase(path);
    first.storage.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT)");
    expect(first.storage.run("INSERT INTO notes (text) VALUES (?)", ["a"])).toEqual({ changes: 1 });
    first.storage.run("INSERT INTO notes (text) VALUES (:text)", { text: "b" });
    first.storage.kv.set("count", { n: 2 });
    first.storage.kv.set("gone", 1);
    first.storage.kv.delete("gone");
    first.storage.kv.set("unset", 1);
    first.storage.kv.set("unset", undefined);
    first.setCursor(42);
    first.saveSettings({ url: "x" });
    expect(() =>
      first.storage.transaction(() => {
        first.storage.run("INSERT INTO notes (text) VALUES ('c')");
        throw new Error("roll back");
      }),
    ).toThrow("roll back");
    first.close();

    const second = openPluginDatabase(path);
    expect(second.storage.all("SELECT text FROM notes ORDER BY id")).toEqual([
      { text: "a" },
      { text: "b" },
    ]);
    expect(second.storage.get("SELECT count(*) AS n FROM notes")).toEqual({ n: 2 });
    expect(second.storage.kv.get("count")).toEqual({ n: 2 });
    expect([second.storage.kv.get("gone"), second.storage.kv.get("unset")]).toEqual([
      undefined,
      undefined,
    ]);
    expect([second.cursor(), second.savedSettings()]).toEqual([42, { url: "x" }]);
    second.close();

    const fresh = openPluginDatabase(join(tempDir(), "q.sqlite"));
    expect([fresh.cursor(), fresh.savedSettings()]).toEqual([0, {}]);
    fresh.close();
  });
});

describe("setUpPlugin", () => {
  const plugin = (setup: Parameters<typeof definePlugin>[0]["setup"]) =>
    definePlugin({ id: "pp", name: "P", version: "1.0.0", apiVersion: PLUGIN_API_VERSION, setup });

  it("collects registrations", async () => {
    const runtime = await setUpPlugin(
      plugin((api) => {
        expect(api.pluginId).toBe("pp");
        api.onEvent(["order.*", "shift.closed"], () => {});
        api.route({ method: "GET", path: "/a/:id", handler: () => null });
        api.route({ method: "POST", path: "/a/:id", handler: () => null });
        api.job({ id: "nightly", schedule: { dailyAt: "03:30" }, run: () => {} });
        api.defineEvent("noted");
        api.onTenantStart(() => {});
      }),
    );
    expect([
      runtime.handlers.length,
      runtime.routes.length,
      runtime.jobs.length,
      runtime.tenantStart.length,
    ]).toEqual([1, 2, 1, 1]);
    expect([...runtime.events.keys()]).toEqual(["ext.pp.noted"]);
    expect((await setUpPlugin({ ...plugin(undefined) })).handlers).toEqual([]);
  });

  it("rejects invalid registrations", async () => {
    const cases: [Parameters<typeof plugin>[0], RegExp][] = [
      [(api) => api.onEvent([], () => {}), /at least one/],
      [(api) => api.onEvent("Order Closed", () => {}), /Invalid event pattern/],
      [(api) => api.route({ method: "TRACE" as "GET", path: "/", handler: () => null }), /method/],
      [(api) => api.route({ method: "GET", path: "no-slash", handler: () => null }), /path/],
      [(api) => api.route({ method: "GET", path: "/../x", handler: () => null }), /path/],
      [
        (api) => {
          api.route({ method: "GET", path: "/x", handler: () => null });
          api.route({ method: "GET", path: "/x", handler: () => null });
        },
        /registered twice/,
      ],
      [(api) => api.job({ id: "Bad", schedule: { everyMinutes: 1 }, run: () => {} }), /job id/],
      [(api) => api.job({ id: "j", schedule: { everyMinutes: 0 }, run: () => {} }), /schedule/],
      [(api) => api.job({ id: "j", schedule: { dailyAt: "25:00" }, run: () => {} }), /schedule/],
      [
        (api) => {
          api.job({ id: "j", schedule: { everyMinutes: 1 }, run: () => {} });
          api.job({ id: "j", schedule: { everyMinutes: 1 }, run: () => {} });
        },
        /registered twice/,
      ],
      [
        (api) => {
          api.defineEvent("x");
          api.defineEvent("x");
        },
        /defined twice/,
      ],
    ];
    for (const [setup, expected] of cases)
      await expect(setUpPlugin(plugin(setup))).rejects.toThrow(expected);
  });

  it("refuses registrations after setup", async () => {
    let saved: Parameters<NonNullable<Parameters<typeof plugin>[0]>>[0] | undefined;
    await setUpPlugin(
      plugin((api) => {
        saved = api;
      }),
    );
    expect(() => saved?.onEvent("*", () => {})).toThrow(/only be called during setup/);
  });

  it("matches event patterns", () => {
    expect(matches(["*"], "anything")).toBe(true);
    expect(matches(["order.*"], "order.closed")).toBe(true);
    expect(matches(["order.*"], "orders.closed")).toBe(false);
    expect(matches(["ext.p.*"], "ext.p.noted")).toBe(true);
    expect(matches(["shift.closed"], "shift.closed")).toBe(true);
    expect(matches(["shift.closed"], "shift.opened")).toBe(false);
  });
});

describe("jobs", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("work out the next run", () => {
    const from = new Date(2026, 9, 27, 10, 0);
    expect(nextRunAt({ everyMinutes: 15 }, from)).toEqual(new Date(2026, 9, 27, 10, 15));
    expect(nextRunAt({ dailyAt: "03:30" }, from)).toEqual(new Date(2026, 9, 28, 3, 30));
    expect(nextRunAt({ dailyAt: "22:00" }, from)).toEqual(new Date(2026, 9, 27, 22, 0));
    expect(nextRunAt({ dailyAt: "10:00" }, from)).toEqual(new Date(2026, 9, 28, 10, 0));
  });

  it("run on schedule, skip overlaps, and log failures", async () => {
    vi.useFakeTimers({ now: new Date(2026, 9, 27, 10, 0) });
    const errors: unknown[] = [];
    const ctx = { log: { error: (...args: unknown[]) => errors.push(args) } } as never;
    let runs = 0;
    let release: () => void = () => {};
    const runner = new JobRunner(
      {
        id: "sync",
        schedule: { everyMinutes: 1 },
        run: async () => {
          runs += 1;
          if (runs === 1) await new Promise<void>((resolve) => (release = resolve));
          if (runs === 2) throw new Error("offline");
        },
      },
      ctx,
    );
    runner.start();
    expect(runner.status()).toEqual({
      id: "sync",
      nextRunAt: new Date(2026, 9, 27, 10, 1).toISOString(),
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000); // still running: skipped
    expect(runs).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toBe(2);
    expect(runner.status()).toMatchObject({ lastError: "offline" });
    expect(errors).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runner.status().lastError).toBeUndefined();
    await runner.stop();
    expect(runner.status().nextRunAt).toBeUndefined();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(runs).toBe(3);
  });
});
