import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_API_VERSION } from "@openkedai/plugin-sdk";
import { describe, expect, it } from "vitest";
import { checkDefinition } from "./definition";
import { tempDir } from "./kernel.testkit";
import { loadPlugins } from "./load";

const source = (id: string, extra = "") =>
  `export default { id: "${id}", name: "${id}", version: "1.0.0", apiVersion: ${PLUGIN_API_VERSION}${extra} };\n`;

describe("loadPlugins", () => {
  it("loads files and package folders from the plugins folder", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "single.mjs"), source("single"));
    writeFileSync(join(dir, "notes.txt"), "not a plugin");
    mkdirSync(join(dir, ".hidden"));
    for (const [name, pkg] of [
      ["exports-string", { exports: "./lib/main.js" }],
      ["exports-import", { exports: { ".": { import: "./lib/main.js" } } }],
      ["exports-default", { exports: { ".": { default: "./lib/main.js" } } }],
      ["main", { main: "./lib/main.js" }],
    ] as const) {
      mkdirSync(join(dir, name, "lib"), { recursive: true });
      writeFileSync(join(dir, name, "package.json"), JSON.stringify({ type: "module", ...pkg }));
      writeFileSync(join(dir, name, "lib", "main.js"), source(name));
    }
    mkdirSync(join(dir, "index-only"));
    writeFileSync(join(dir, "index-only", "index.mjs"), source("index-only"));
    mkdirSync(join(dir, "empty"));

    const result = await loadPlugins({ dir });
    expect(result.plugins.map((plugin) => plugin.id)).toEqual([
      "exports-default",
      "exports-import",
      "exports-string",
      "index-only",
      "main",
      "single",
    ]);
    expect(result.problems).toEqual([
      { source: join(dir, "empty"), problem: "No package.json main/exports or index.js" },
    ]);
  });

  it("reports what it can't load and skips disabled and duplicate plugins", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "a.mjs"), source("dupe"));
    writeFileSync(join(dir, "b.mjs"), source("dupe"));
    writeFileSync(join(dir, "c.mjs"), source("off"));
    writeFileSync(join(dir, "d.mjs"), "export const plugin = 42;\n");
    writeFileSync(join(dir, "e.mjs"), "throw new Error('broken on import');\n");

    const result = await loadPlugins({
      dir,
      disabled: ["off"],
      specifiers: ["named-export", "missing-package"],
      importModule: async (specifier) => {
        if (specifier === "named-export")
          return {
            plugin: JSON.parse(
              JSON.stringify({
                id: "named",
                name: "N",
                version: "1.0.0",
                apiVersion: PLUGIN_API_VERSION,
              }),
            ),
          };
        return import(specifier);
      },
    });
    expect(result.plugins.map((plugin) => plugin.id)).toEqual(["dupe", "named"]);
    expect(result.disabled).toEqual(["off"]);
    expect(result.problems).toEqual([
      { source: join(dir, "b.mjs"), problem: 'Another plugin already has the id "dupe"' },
      { source: join(dir, "d.mjs"), problem: expect.stringMatching(/^Not a valid plugin/) },
      { source: join(dir, "e.mjs"), problem: "Could not load: broken on import" },
      { source: "missing-package", problem: expect.stringMatching(/^Could not load/) },
    ]);
  });

  it("takes built-in plugins and ignores a missing folder", async () => {
    const builtIn = {
      id: "core-thing",
      name: "Core",
      version: "1.0.0",
      apiVersion: PLUGIN_API_VERSION,
    };
    const result = await loadPlugins({ builtIn: [builtIn], dir: join(tempDir(), "missing") });
    expect(result.plugins).toEqual([builtIn]);
    expect(await loadPlugins({})).toEqual({ plugins: [], problems: [], disabled: [] });
  });
});

describe("checkDefinition", () => {
  const base = { id: "ok", name: "OK", version: "1.2.3", apiVersion: PLUGIN_API_VERSION };

  it("accepts a valid plugin", () => {
    expect(checkDefinition(base)).toEqual({ definition: base });
  });

  it("explains what is wrong", () => {
    const problems = [
      [{ ...base, id: "Not OK" }, /id: Expected 2–40/],
      [{ ...base, version: "one" }, /version: Expected a semver/],
      [{ ...base, apiVersion: 99 }, /Written for plugin API 99; this server supports 1 to 3/],
      [{ ...base, setup: "nope" }, /setup/],
      [
        { ...base, settings: [1, 2].map(() => ({ key: "k", type: "boolean", label: "K" })) },
        /Duplicate setting "k"/,
      ],
      [
        {
          ...base,
          settings: [
            {
              key: "k",
              type: "select",
              label: "K",
              options: [{ value: "a", label: "A" }],
              default: "b",
            },
          ],
        },
        /default is not one of its options/,
      ],
      [null, /plugin: /],
    ] as const;
    for (const [value, expected] of problems) {
      const result = checkDefinition(value);
      expect("problem" in result && result.problem, JSON.stringify(value)).toMatch(expected);
    }
  });
});
