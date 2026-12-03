import { extensionEventType } from "@openkedai/events";
import type {
  EventHandler,
  EventPattern,
  JobDefinition,
  PaymentProvider,
  PluginApi,
  PluginContext,
  PluginDefinition,
  RouteDefinition,
  StandardSchemaV1,
} from "@openkedai/plugin-sdk";

/** Everything a plugin registered during `setup`. */
export type PluginRuntime = {
  definition: PluginDefinition;
  handlers: { patterns: readonly EventPattern[]; handler: EventHandler }[];
  routes: RouteDefinition[];
  jobs: JobDefinition[];
  /** Full event type (`ext.<id>.<name>`) → optional payload schema. */
  events: Map<string, StandardSchemaV1 | undefined>;
  tenantStart: ((ctx: PluginContext) => void | Promise<void>)[];
  /** Takes the payments of the plugin's integrated tenders (ADR 0027). */
  payments?: PaymentProvider;
};

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const ROUTE_PATH =
  /^\/(?:[A-Za-z0-9_~.-]+|:[A-Za-z_][A-Za-z0-9_]*)?(?:\/(?:[A-Za-z0-9_~.-]+|:[A-Za-z_][A-Za-z0-9_]*))*$/;
const JOB_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const DAILY = /^([01]\d|2[0-3]):[0-5]\d$/;

function checkPattern(pattern: string): void {
  if (pattern === "*" || /^[a-z0-9_.-]+(\.\*)?$/.test(pattern)) return;
  throw new Error(`Invalid event pattern "${pattern}"`);
}

/** True when an event type matches one of the patterns. */
export function matches(patterns: readonly EventPattern[], type: string): boolean {
  return patterns.some((pattern) =>
    pattern === "*"
      ? true
      : pattern.endsWith(".*")
        ? type.startsWith(pattern.slice(0, -1))
        : pattern === type,
  );
}

/**
 * Runs the plugin's `setup` and collects what it registered. Throws if `setup`
 * throws or registers something invalid; the plugin is then not started.
 */
export async function setUpPlugin(definition: PluginDefinition): Promise<PluginRuntime> {
  const runtime: PluginRuntime = {
    definition,
    handlers: [],
    routes: [],
    jobs: [],
    events: new Map(),
    tenantStart: [],
  };
  let open = true;
  const during =
    <A extends unknown[]>(name: string, fn: (...args: A) => void) =>
    (...args: A) => {
      if (!open) throw new Error(`api.${name}() can only be called during setup`);
      fn(...args);
    };

  const api: PluginApi = {
    pluginId: definition.id,
    onEvent: during(
      "onEvent",
      (patterns: EventPattern | readonly EventPattern[], handler: EventHandler) => {
        const list = typeof patterns === "string" ? [patterns] : [...patterns];
        if (list.length === 0) throw new Error("onEvent needs at least one event pattern");
        list.forEach(checkPattern);
        runtime.handlers.push({ patterns: list, handler });
      },
    ),
    route: during("route", (definition: RouteDefinition) => {
      if (!METHODS.has(definition.method))
        throw new Error(`Invalid route method "${definition.method}"`);
      const dotSegment = definition.path.split("/").some((part) => part === "." || part === "..");
      if (!ROUTE_PATH.test(definition.path) || dotSegment) {
        throw new Error(`Invalid route path "${definition.path}"`);
      }
      const taken = runtime.routes.some(
        (other) => other.method === definition.method && other.path === definition.path,
      );
      if (taken)
        throw new Error(`Route ${definition.method} ${definition.path} is registered twice`);
      runtime.routes.push(definition);
    }) as PluginApi["route"],
    job: during("job", (job: JobDefinition) => {
      if (!JOB_ID.test(job.id)) throw new Error(`Invalid job id "${job.id}"`);
      if (runtime.jobs.some((other) => other.id === job.id)) {
        throw new Error(`Job "${job.id}" is registered twice`);
      }
      const { schedule } = job;
      const valid =
        "everyMinutes" in schedule
          ? Number.isInteger(schedule.everyMinutes) && schedule.everyMinutes >= 1
          : DAILY.test(schedule.dailyAt);
      if (!valid) throw new Error(`Job "${job.id}" has an invalid schedule`);
      runtime.jobs.push(job);
    }),
    defineEvent: during("defineEvent", (name: string, schema?: StandardSchemaV1) => {
      const type = extensionEventType(definition.id, name);
      if (runtime.events.has(type)) throw new Error(`Event "${name}" is defined twice`);
      runtime.events.set(type, schema);
    }),
    onTenantStart: during(
      "onTenantStart",
      (handler: (ctx: PluginContext) => void | Promise<void>) => {
        runtime.tenantStart.push(handler);
      },
    ),
    payments: during("payments", (provider: PaymentProvider) => {
      if (runtime.payments) throw new Error("api.payments() can be called only once");
      const missing = (["start", "status", "cancel"] as const).filter(
        (name) => typeof provider?.[name] !== "function",
      );
      if (missing.length > 0) throw new Error(`The payment provider has no ${missing.join(", ")}`);
      runtime.payments = provider;
    }),
  };

  try {
    await definition.setup?.(api);
  } finally {
    open = false;
  }
  return runtime;
}
