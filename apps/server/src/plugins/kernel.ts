import { join } from "node:path";
import type { PosExtras } from "@openkedai/core";
import { contributionsSchema, mergeExtras } from "@openkedai/events";
import type {
  PaymentProvider,
  PluginContext,
  PluginDefinition,
  SettingValues,
} from "@openkedai/plugin-sdk";
import type { FastifyBaseLogger } from "fastify";
import type { Tenant, TenantSpace } from "../tenants";
import { type ConsumerStatus, defaultBackoff, EventConsumer } from "./consumer";
import { createPluginContext, pluginLogger } from "./context";
import { JobRunner, type JobStatus } from "./jobs";
import type { LoadProblem } from "./load";
import { type PluginRuntime, setUpPlugin } from "./registry";
import { hasPlainSecrets, openSecrets, type SecretBox, sealSecrets } from "./secrets";
import { checkSettings, resolveSettings, visibleSettings } from "./settings";
import { openPluginDatabase, type PluginDatabase } from "./storage";

export type PluginKernelOptions = {
  plugins: readonly PluginDefinition[];
  /** Plugins the loader couldn't load, reported in the status. */
  problems?: readonly LoadProblem[];
  tenants: TenantSpace;
  log: FastifyBaseLogger;
  env?: NodeJS.ProcessEnv;
  backoff?: (failures: number) => number;
  now?: () => Date;
  /** Encrypts settings marked secret at rest; without it they are stored as typed. */
  secrets?: SecretBox;
};

/** A running plugin for one tenant. */
type Instance = {
  tenant: Tenant;
  db: PluginDatabase;
  ctx: PluginContext;
  settings: SettingValues;
  consumer?: EventConsumer;
  jobs: JobRunner[];
};

type Plugin = {
  definition: PluginDefinition;
  runtime?: PluginRuntime;
  /** Why the plugin isn't running anywhere: `setup` threw. */
  problem?: string;
  instances: Map<string, Instance>;
  /** Tenants where the plugin failed to start, with why. */
  tenantProblems: Map<string, string>;
};

export type TenantPluginStatus = {
  tenantId: string;
  state: "running" | "failed";
  problem?: string;
  events?: ConsumerStatus;
  jobs?: JobStatus[];
};

export type PluginStatus =
  | {
      id: string;
      name: PluginDefinition["name"];
      version: string;
      description?: PluginDefinition["description"];
      state: "running" | "failed";
      problem?: string;
      tenants: TenantPluginStatus[];
    }
  | { source: string; state: "not loaded"; problem: string };

/**
 * Runs server plugins (ADR 0018): sets each up once, then for every tenant
 * opens its database, starts its event consumer and jobs, and serves its
 * routes, settings and POS items. One plugin failing never stops another.
 */
export class PluginKernel {
  private readonly options: PluginKernelOptions;
  private readonly plugins: Plugin[];
  private started = false;
  private readonly settingsListeners: ((tenantId: string, pluginId: string) => void)[] = [];

  constructor(options: PluginKernelOptions) {
    this.options = options;
    this.plugins = options.plugins.map((definition) => ({
      definition,
      instances: new Map(),
      tenantProblems: new Map(),
    }));
  }

  /** Runs every plugin's `setup`, then starts each plugin for each tenant. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    for (const plugin of this.plugins) {
      try {
        plugin.runtime = await setUpPlugin(plugin.definition);
      } catch (error) {
        plugin.problem = `setup failed: ${message(error)}`;
        this.log(plugin).error(
          { error: message(error) },
          "Plugin setup failed; plugin not started",
        );
      }
    }
    await this.refreshTenants();
  }

  /** Starts plugins for tenants added since the last call (e.g. after first-run setup). */
  async refreshTenants(): Promise<void> {
    for (const tenant of await this.options.tenants.list()) {
      for (const plugin of this.plugins) {
        if (plugin.runtime && !plugin.instances.has(tenant.id)) {
          await this.startInstance(plugin, plugin.runtime, tenant);
        }
      }
    }
  }

  /** New events were stored for a tenant: wake its plugins' consumers. */
  notify(tenantId: string): void {
    for (const plugin of this.plugins) plugin.instances.get(tenantId)?.consumer?.notify();
  }

  /** Waits until every consumer of the tenant has caught up or is failing (for tests and shutdown). */
  async settled(tenantId: string): Promise<void> {
    for (const plugin of this.plugins) await plugin.instances.get(tenantId)?.consumer?.settled();
  }

  /** Ids of plugins with a runtime, so routes can be mounted for them. */
  runtimes(): PluginRuntime[] {
    return this.plugins.flatMap((plugin) => (plugin.runtime ? [plugin.runtime] : []));
  }

  context(tenantId: string, pluginId: string): PluginContext | undefined {
    return this.find(pluginId)?.instances.get(tenantId)?.ctx;
  }

  /** The POS items every running plugin contributes for a tenant, ids prefixed with the plugin id. */
  extras(tenantId: string): PosExtras {
    const sources = this.plugins.flatMap((plugin) => {
      const instance = plugin.instances.get(tenantId);
      const { contributes } = plugin.definition;
      if (!instance || contributes === undefined) return [];
      try {
        const declared =
          typeof contributes === "function" ? contributes(instance.settings) : contributes;
        const parsed = contributionsSchema.safeParse(declared);
        if (parsed.success) {
          // Only a plugin with a payment provider can take a payment itself.
          const payments = plugin.runtime?.payments !== undefined;
          const tenders = parsed.data.tenders.map(({ integrated, ...tender }) =>
            integrated && payments ? { ...tender, integrated } : tender,
          );
          return [{ source: plugin.definition.id, extras: { ...parsed.data, tenders } }];
        }
        this.log(plugin).warn(
          { issues: parsed.error.issues },
          "Plugin POS items are invalid; ignored",
        );
      } catch (error) {
        this.log(plugin).warn({ error: message(error) }, "Plugin POS items failed; ignored");
      }
      return [];
    });
    return mergeExtras(sources);
  }

  /**
   * The payment provider for an integrated tender (`<plugin>:<id>`) of a tenant (ADR 0027),
   * with the plugin's context; undefined when the tender isn't an integrated one there.
   */
  paymentProvider(
    tenantId: string,
    tenderId: string,
  ): { provider: PaymentProvider; ctx: PluginContext; tenderId: string } | undefined {
    const tender = this.extras(tenantId).tenders.find((candidate) => candidate.id === tenderId);
    if (!tender?.integrated) return undefined;
    const pluginId = tenderId.slice(0, tenderId.indexOf(":"));
    const plugin = this.find(pluginId);
    const instance = plugin?.instances.get(tenantId);
    const provider = plugin?.runtime?.payments;
    if (!instance || !provider) return undefined;
    return { provider, ctx: instance.ctx, tenderId: tenderId.slice(pluginId.length + 1) };
  }

  /** A plugin's settings form and current values for a tenant, secrets hidden. */
  settingsOf(tenantId: string, pluginId: string) {
    const plugin = this.find(pluginId);
    const instance = plugin?.instances.get(tenantId);
    if (!plugin || !instance) return undefined;
    const fields = plugin.definition.settings ?? [];
    return { fields, values: visibleSettings(fields, instance.settings) };
  }

  /** Saves settings for a tenant; `null` clears a saved value. */
  saveSettings(
    tenantId: string,
    pluginId: string,
    values: Readonly<Record<string, unknown>>,
  ): { saved: true } | { problems: Record<string, string> } | undefined {
    const plugin = this.find(pluginId);
    const instance = plugin?.instances.get(tenantId);
    if (!plugin || !instance) return undefined;
    const checked = checkSettings(plugin.definition.settings ?? [], values);
    if ("problems" in checked) return checked;
    const saved = this.readSaved(instance.db);
    for (const [key, value] of Object.entries(checked.values)) {
      if (value === null) delete saved[key];
      else saved[key] = value;
    }
    this.writeSaved(plugin.definition, instance.db, saved);
    instance.settings = this.resolve(plugin.definition, saved);
    for (const listener of this.settingsListeners) listener(tenantId, pluginId);
    return { saved: true };
  }

  /** Calls `listener` after a tenant's settings are saved: what a plugin adds to the POS may follow them. */
  onSettingsSaved(listener: (tenantId: string, pluginId: string) => void): void {
    this.settingsListeners.push(listener);
  }

  /** Skips the event a plugin keeps failing on for a tenant. */
  async skipFailedEvent(tenantId: string, pluginId: string): Promise<boolean> {
    const consumer = this.find(pluginId)?.instances.get(tenantId)?.consumer;
    return consumer ? consumer.skip() : false;
  }

  status(tenantId?: string): PluginStatus[] {
    const loaded = this.plugins.map((plugin): PluginStatus => {
      const { id, name, version, description } = plugin.definition;
      const tenants: TenantPluginStatus[] = [
        ...[...plugin.instances.values()].map(({ tenant, consumer, jobs }) => ({
          tenantId: tenant.id,
          state: "running" as const,
          ...(consumer && { events: consumer.status() }),
          ...(jobs.length > 0 && { jobs: jobs.map((job) => job.status()) }),
        })),
        ...[...plugin.tenantProblems].map(([id, problem]) => ({
          tenantId: id,
          state: "failed" as const,
          problem,
        })),
      ].filter((entry) => tenantId === undefined || entry.tenantId === tenantId);
      return {
        id,
        name,
        version,
        ...(description !== undefined && { description }),
        state: plugin.problem ? "failed" : "running",
        ...(plugin.problem !== undefined && { problem: plugin.problem }),
        tenants,
      };
    });
    const notLoaded = (this.options.problems ?? []).map(
      ({ source, problem }): PluginStatus => ({ source, state: "not loaded", problem }),
    );
    return [...loaded, ...notLoaded];
  }

  async stop(): Promise<void> {
    for (const plugin of this.plugins) {
      for (const instance of plugin.instances.values()) {
        await instance.consumer?.stop();
        await Promise.all(instance.jobs.map((job) => job.stop()));
        instance.db.close();
      }
      plugin.instances.clear();
    }
    this.started = false;
  }

  private async startInstance(plugin: Plugin, runtime: PluginRuntime, tenant: Tenant) {
    const { id } = plugin.definition;
    const log = this.options.log.child({ plugin: id, tenant: tenant.id });
    let db: PluginDatabase | undefined;
    try {
      db = openPluginDatabase(join(tenant.pluginDir, `${id}.sqlite`));
      const opened = db;
      const saved = this.readSaved(opened);
      // Secrets saved before they were encrypted are encrypted now. A secret this key can't open
      // is left alone, in case the right key file comes back.
      if (this.options.secrets && hasPlainSecrets(plugin.definition, opened.savedSettings())) {
        const { secrets } = this.options;
        opened.saveSettings(
          sealSecrets(plugin.definition.settings ?? [], opened.savedSettings(), secrets),
        );
      }
      const instance: Instance = {
        tenant,
        db: opened,
        settings: this.resolve(plugin.definition, saved),
        jobs: [],
        ctx: undefined as unknown as PluginContext,
      };
      instance.ctx = createPluginContext({
        runtime,
        tenant,
        db: opened,
        settings: () => instance.settings,
        log: pluginLogger(log),
        lastSeq: await tenant.events.lastDeviceSeq(`plugin:${id}`),
        stored: () => this.notify(tenant.id),
        ...(this.options.now && { now: this.options.now }),
      });
      for (const handler of runtime.tenantStart) await handler(instance.ctx);

      if (runtime.handlers.length > 0) {
        instance.consumer = new EventConsumer({
          store: tenant.events,
          db: opened,
          handlers: runtime.handlers,
          ctx: instance.ctx,
          backoff: this.options.backoff ?? defaultBackoff,
          ...(this.options.now && { now: this.options.now }),
        });
      }
      instance.jobs = runtime.jobs.map((job) => new JobRunner(job, instance.ctx, this.options.now));
      plugin.instances.set(tenant.id, instance);
      plugin.tenantProblems.delete(tenant.id);
      instance.consumer?.notify(); // catch up on events stored while it was stopped
      for (const job of instance.jobs) job.start();
    } catch (error) {
      db?.close();
      plugin.tenantProblems.set(tenant.id, `start failed: ${message(error)}`);
      log.error({ error: message(error) }, "Plugin failed to start for tenant");
    }
  }

  /** Saved settings with secrets opened. */
  private readSaved(db: PluginDatabase): Record<string, unknown> {
    const stored = db.savedSettings();
    return this.options.secrets ? openSecrets(stored, this.options.secrets) : { ...stored };
  }

  private writeSaved(
    definition: PluginDefinition,
    db: PluginDatabase,
    saved: Record<string, unknown>,
  ) {
    const { secrets } = this.options;
    db.saveSettings(secrets ? sealSecrets(definition.settings ?? [], saved, secrets) : saved);
  }

  private resolve(definition: PluginDefinition, saved: Record<string, unknown>): SettingValues {
    return resolveSettings(definition.id, definition.settings ?? [], saved, this.options.env ?? {});
  }

  private find(pluginId: string): Plugin | undefined {
    return this.plugins.find((plugin) => plugin.definition.id === pluginId);
  }

  private log(plugin: Plugin): FastifyBaseLogger {
    return this.options.log.child({ plugin: plugin.definition.id });
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
