import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PluginDefinition } from "@openkedai/plugin-sdk";
import { checkDefinition } from "./definition";

export type LoadProblem = { source: string; problem: string };

export type LoadResult = {
  plugins: PluginDefinition[];
  problems: LoadProblem[];
  /** Ids turned off with `OPENKEDAI_PLUGINS_DISABLED`. */
  disabled: string[];
};

export type LoadOptions = {
  /** Plugins that ship with the server or are passed in code. */
  builtIn?: readonly PluginDefinition[];
  /** Folder of plugins: a `.js`/`.mjs` file, or a folder with a `package.json`, each. */
  dir?: string;
  /** Module specifiers (installed packages or absolute paths) from `OPENKEDAI_PLUGINS`. */
  specifiers?: readonly string[];
  disabled?: readonly string[];
  /** For tests. */
  importModule?: (specifier: string) => Promise<unknown>;
};

/**
 * Finds, imports and checks plugins. A plugin that can't be loaded is reported
 * and skipped; it never stops the server from starting.
 */
export async function loadPlugins(options: LoadOptions): Promise<LoadResult> {
  const importModule = options.importModule ?? ((specifier: string) => import(specifier));
  const disabledIds = new Set(options.disabled ?? []);
  const result: LoadResult = { plugins: [], problems: [], disabled: [] };

  const add = (source: string, value: unknown) => {
    const checked = checkDefinition(value);
    if ("problem" in checked) {
      result.problems.push({ source, problem: checked.problem });
      return;
    }
    const { definition } = checked;
    if (disabledIds.has(definition.id)) {
      result.disabled.push(definition.id);
    } else if (result.plugins.some((plugin) => plugin.id === definition.id)) {
      result.problems.push({
        source,
        problem: `Another plugin already has the id "${definition.id}"`,
      });
    } else {
      result.plugins.push(definition);
    }
  };

  for (const plugin of options.builtIn ?? []) add(`built-in:${plugin.id}`, plugin);

  const sources = [
    ...(options.dir ? findInDir(options.dir, result.problems) : []),
    ...(options.specifiers ?? []).map((specifier) => ({ source: specifier, specifier })),
  ];
  for (const { source, specifier } of sources) {
    try {
      const module = (await importModule(specifier)) as { default?: unknown; plugin?: unknown };
      add(source, module.default ?? module.plugin);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.problems.push({ source, problem: `Could not load: ${message}` });
    }
  }
  return result;
}

function findInDir(dir: string, problems: LoadProblem[]): { source: string; specifier: string }[] {
  if (!existsSync(dir)) return [];
  const found: { source: string; specifier: string }[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      const entry = packageEntry(path);
      if (entry) found.push({ source: path, specifier: pathToFileURL(entry).href });
      else problems.push({ source: path, problem: "No package.json main/exports or index.js" });
    } else if ([".js", ".mjs"].includes(extname(name))) {
      found.push({ source: path, specifier: pathToFileURL(path).href });
    }
  }
  return found;
}

/** The file a plugin folder's `package.json` points at, or its `index.js`/`index.mjs`. */
function packageEntry(dir: string): string | undefined {
  const manifest = join(dir, "package.json");
  if (existsSync(manifest)) {
    const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
      main?: string;
      exports?: string | Record<string, unknown>;
    };
    const root = typeof pkg.exports === "object" ? pkg.exports["."] : pkg.exports;
    const target =
      typeof root === "string"
        ? root
        : typeof root === "object" && root !== null
          ? ((root as Record<string, unknown>).import ?? (root as Record<string, unknown>).default)
          : undefined;
    const entry = typeof target === "string" ? target : pkg.main;
    if (entry) return join(dir, entry);
  }
  for (const index of ["index.js", "index.mjs"]) {
    if (existsSync(join(dir, index))) return join(dir, index);
  }
  return undefined;
}
