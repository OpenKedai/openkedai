import { join } from "node:path";
import type { PluginDefinition } from "@openkedai/plugin-sdk";
import type { FastifyInstance } from "fastify";
import type { Config } from "../config";
import type { TenantSpace } from "../tenants";
import { PluginKernel } from "./kernel";
import { loadPlugins } from "./load";
import { defaultGuard, mountPluginRoutes, type RouteGuard } from "./routes";
import { SecretBox } from "./secrets";

export { PluginKernel, type PluginStatus } from "./kernel";
export { defaultGuard, type RouteGuard } from "./routes";

export type PluginOptions = {
  /** With `dataDir`, settings marked secret are encrypted with `<dataDir>/plugin-secrets.key`. */
  config: Pick<Config, "pluginsDir" | "plugins" | "pluginsDisabled"> & { dataDir?: string };
  tenants: TenantSpace;
  env?: NodeJS.ProcessEnv;
  builtIn?: readonly PluginDefinition[];
  guard?: RouteGuard;
  /** For tests. */
  importModule?: (specifier: string) => Promise<unknown>;
  backoff?: (failures: number) => number;
};

/**
 * Loads plugins, starts them for every tenant and mounts their routes. Call
 * before `app.listen()`; the kernel stops when the app closes.
 */
export async function setUpPlugins(
  app: FastifyInstance,
  options: PluginOptions,
): Promise<PluginKernel> {
  const { config, tenants } = options;
  const loaded = await loadPlugins({
    dir: config.pluginsDir,
    specifiers: config.plugins,
    disabled: config.pluginsDisabled,
    ...(options.builtIn && { builtIn: options.builtIn }),
    ...(options.importModule && { importModule: options.importModule }),
  });
  for (const { source, problem } of loaded.problems) {
    app.log.warn({ source, problem }, "Plugin not loaded");
  }
  if (loaded.disabled.length > 0) app.log.info({ plugins: loaded.disabled }, "Plugins disabled");

  const kernel = new PluginKernel({
    plugins: loaded.plugins,
    problems: loaded.problems,
    tenants,
    log: app.log,
    env: options.env ?? {},
    ...(options.backoff && { backoff: options.backoff }),
    ...(config.dataDir && {
      secrets: SecretBox.fromFile(join(config.dataDir, "plugin-secrets.key")),
    }),
  });
  await kernel.start();
  app.log.info(
    { plugins: loaded.plugins.map((plugin) => `${plugin.id}@${plugin.version}`) },
    "Plugins started",
  );

  const guard = options.guard ?? defaultGuard(async () => (await tenants.list()).map((t) => t.id));
  mountPluginRoutes(app, kernel, guard);
  app.addHook("onClose", async () => {
    await kernel.stop();
  });
  return kernel;
}
