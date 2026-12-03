import type { AnyEvent, ExtensionEvent } from "@openkedai/core";
import { allStockLevels } from "@openkedai/db";
import { createExtensionEventFactory, extensionEventType } from "@openkedai/events";
import type {
  PluginContext,
  PluginEvent,
  PluginLogger,
  SettingValues,
  StandardSchemaV1,
} from "@openkedai/plugin-sdk";
import type { FastifyBaseLogger } from "fastify";
import type { Tenant } from "../tenants";
import type { PluginRuntime } from "./registry";
import type { PluginDatabase } from "./storage";

/** Adapts the server's (pino) logger to the plugin logger, tagged with plugin and tenant. */
export function pluginLogger(log: FastifyBaseLogger): PluginLogger {
  return {
    debug: (message, data) => log.debug(data ?? {}, message),
    info: (message, data) => log.info(data ?? {}, message),
    warn: (message, data) => log.warn(data ?? {}, message),
    error: (message, data) => log.error(data ?? {}, message),
  };
}

export type ContextOptions = {
  runtime: PluginRuntime;
  tenant: Tenant;
  db: PluginDatabase;
  settings: () => SettingValues;
  log: PluginLogger;
  /** The plugin's last stored sequence number, so its events keep counting up. */
  lastSeq: number;
  /** Called after the plugin stores an event, to wake consumers. */
  stored: () => void;
  now?: () => Date;
};

/** The plugin's view of one tenant: settings, storage, logging, its events, the log. */
export function createPluginContext(options: ContextOptions): PluginContext {
  const { runtime, tenant, db, log, stored } = options;
  const pluginId = runtime.definition.id;
  let seq = options.lastSeq;
  const create = createExtensionEventFactory({
    tenantId: tenant.id,
    outletId: tenant.outletId,
    deviceId: `plugin:${pluginId}`,
    nextDeviceSeq: () => ++seq,
    ...(options.now && { now: options.now }),
  });

  return {
    pluginId,
    tenantId: tenant.id,
    get settings() {
      return options.settings();
    },
    storage: db.storage,
    log,
    async emit(name, payload, emitOptions) {
      const type = extensionEventType(pluginId, name);
      if (!runtime.events.has(type)) {
        throw new Error(`Event "${name}" isn't defined; call api.defineEvent("${name}") in setup`);
      }
      // The envelope check in `create` rejects a schema output that isn't an object.
      const value = (await validate(runtime.events.get(type), payload)) as Record<string, unknown>;
      const event: ExtensionEvent = create(type, value, {
        staffId: `plugin:${pluginId}`,
        ...(emitOptions?.outletId !== undefined && { outletId: emitOptions.outletId }),
      });
      await tenant.events.append([event]);
      stored();
      return asPluginEvent(event);
    },
    events: {
      async get(id) {
        const event = await tenant.events.get(id);
        return event && asPluginEvent(event);
      },
      async forOrder(orderId) {
        return (await tenant.events.forOrder(orderId)).map(asPluginEvent);
      },
    },
    stock: {
      // Levels only: never costs (ADR 0040).
      async onHand(productIds) {
        await tenant.stock.catchUp();
        return allStockLevels(tenant.db, tenant.id, productIds);
      },
    },
  };
}

function asPluginEvent(event: AnyEvent): PluginEvent {
  return event as PluginEvent;
}

/** Validates with a Standard Schema, if there is one; throws with its issues. */
export async function validate<T>(
  schema: StandardSchemaV1<unknown, T> | undefined,
  value: unknown,
): Promise<T> {
  if (!schema) return value as T;
  const result = await schema["~standard"].validate(value);
  if (result.issues) throw new SchemaError(result.issues);
  return result.value;
}

export class SchemaError extends Error {
  readonly issues: string[];

  constructor(issues: readonly StandardSchemaV1.Issue[]) {
    const list = issues.map((issue) => {
      const path = (issue.path ?? [])
        .map((part) => (typeof part === "object" ? String(part.key) : String(part)))
        .join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    });
    super(`Invalid data: ${list.join("; ")}`);
    this.name = "SchemaError";
    this.issues = list;
  }
}
