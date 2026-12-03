import type { Contributions, LocalizedText } from "./contributions";
import type { PaymentProvider } from "./payments";
import type { StandardSchemaV1 } from "./standard-schema";

/**
 * An event from the shop's log, as a plugin sees it: a core event (`order.*`,
 * `shift.*`) or an extension event (`ext.<plugin id>.<name>`). Money is integer
 * sen. Core payloads are described in the OpenKedai docs; check `type` before
 * reading `payload`.
 */
export type PluginEvent = {
  /** ULID: unique, sorts by creation time. */
  id: string;
  type: string;
  schemaVersion: number;
  tenantId: string;
  outletId: string;
  /** The device that wrote it, or `plugin:<id>` for a plugin's own events. */
  deviceId: string;
  staffId: string;
  /** Set on order events. */
  orderId?: string;
  deviceSeq: number;
  /** ISO-8601 with offset, from the device clock. */
  occurredAt: string;
  /** When the hub stored it. */
  receivedAt?: string;
  payload: Record<string, unknown>;
};

/** A setting the owner fills in. Front ends render the form from these. */
export type SettingField = {
  /** Lowercase letters, digits and `_`. */
  key: string;
  label: LocalizedText;
  help?: LocalizedText;
} & (
  | {
      type: "text";
      default?: string;
      required?: boolean;
      maxLength?: number;
      /** Never sent back to a browser once saved (API keys, passwords). */
      secret?: boolean;
    }
  | { type: "number"; default?: number; min?: number; max?: number; integer?: boolean }
  | { type: "boolean"; default?: boolean }
  | {
      type: "select";
      options: readonly { value: string; label: LocalizedText }[];
      default?: string;
    }
);

export type SettingValue = string | number | boolean;
export type SettingValues = Readonly<Record<string, SettingValue | undefined>>;

export type SqlValue = string | number | bigint | null | Uint8Array;
export type SqlParams = readonly SqlValue[] | Readonly<Record<string, SqlValue>>;

/**
 * The plugin's own SQLite database for one tenant: a separate file, so removing
 * a plugin's data never touches the shop's. Synchronous, like better-sqlite3.
 */
export interface PluginStorage {
  exec(sql: string): void;
  run(sql: string, params?: SqlParams): { changes: number };
  all<Row = Record<string, unknown>>(sql: string, params?: SqlParams): Row[];
  get<Row = Record<string, unknown>>(sql: string, params?: SqlParams): Row | undefined;
  /** Runs `fn` in a transaction: all of its writes or none. */
  transaction<T>(fn: () => T): T;
  /** A small key-value store in the same file, for JSON values. */
  kv: {
    get<T = unknown>(key: string): T | undefined;
    set(key: string, value: unknown): void;
    delete(key: string): void;
  };
}

export interface PluginLogger {
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

/** What a handler, route or job can use, scoped to one tenant (shop). */
export interface PluginContext {
  pluginId: string;
  tenantId: string;
  /** This tenant's settings for the plugin, with defaults filled in. */
  settings: SettingValues;
  storage: PluginStorage;
  log: PluginLogger;
  /**
   * Stores one of this plugin's own events (declared with `defineEvent`) in the
   * tenant's log. `name` is the part after `ext.<plugin id>.`.
   */
  emit(
    name: string,
    payload: Record<string, unknown>,
    options?: { outletId?: string },
  ): Promise<PluginEvent>;
  /** Reads the tenant's log. */
  events: {
    get(id: string): Promise<PluginEvent | undefined>;
    /** An order's events, sorted by id. */
    forOrder(orderId: string): Promise<PluginEvent[]>;
  };
  /**
   * Reads stock on hand (API 3, ADR 0040): thousandths per outlet and product (one piece is
   * 1,000), caught up with the log first. Read only: stock moves through `stock.*` events and
   * sales, which plugins can't write. Products with nothing on hand are left out.
   */
  stock: {
    onHand(
      productIds?: readonly string[],
    ): Promise<{ outletId: string; productId: string; onHand: number }[]>;
  };
}

/**
 * Event types a handler wants: exact types (`order.closed`), a prefix ending in
 * `.*` (`order.*`, `ext.loyalty.*`), or `*` for everything.
 */
export type EventPattern = string;

export type EventHandler = (event: PluginEvent, ctx: PluginContext) => void | Promise<void>;

/**
 * Who may call a route. `public`: anyone who can reach the server. `device`: a
 * paired POS device. `staff`: a paired POS device or an owner or manager signed
 * in to the back office. `owner`: an owner or manager signed in to the back
 * office. Default `owner`.
 */
export type RouteAccess = "public" | "device" | "staff" | "owner";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RouteRequest<Body = unknown> = {
  /** Path parameters, from `:name` segments. */
  params: Readonly<Record<string, string>>;
  query: Readonly<Record<string, string | string[] | undefined>>;
  /** The JSON body, validated by the route's `body` schema when it has one. */
  body: Body;
  headers: Readonly<Record<string, string | string[] | undefined>>;
};

export type RouteDefinition<Body = unknown> = {
  method: HttpMethod;
  /** Under `/api/ext/<plugin id>`, e.g. `/summary` or `/orders/:orderId`. */
  path: string;
  access?: RouteAccess;
  body?: StandardSchemaV1<unknown, Body>;
  /**
   * Returns the JSON body (status 200), or `respond(status, body)`. Throw
   * `new PluginHttpError(status, message)` to answer with an error.
   */
  handler: (request: RouteRequest<Body>, ctx: PluginContext) => unknown | Promise<unknown>;
};

export type JobDefinition = {
  /** Unique within the plugin. */
  id: string;
  /**
   * When to run, per tenant: every N minutes (at least 1), or daily at a local
   * time on the server's clock, `HH:MM`.
   */
  schedule: { everyMinutes: number } | { dailyAt: string };
  run: (ctx: PluginContext) => void | Promise<void>;
};

/** What `setup` registers with. Call these only during `setup`. */
export interface PluginApi {
  readonly pluginId: string;
  /**
   * Handles events after they are stored, in storage order, at least once each:
   * the server remembers how far each plugin got and catches up after a restart.
   * A handler that throws is retried with backoff; later events wait for it.
   */
  onEvent(patterns: EventPattern | readonly EventPattern[], handler: EventHandler): void;
  route<Body>(definition: RouteDefinition<Body>): void;
  job(definition: JobDefinition): void;
  /**
   * Declares one of the plugin's own event types, `ext.<plugin id>.<name>`. The
   * payload is checked against `schema` on `emit`.
   */
  defineEvent<Payload extends Record<string, unknown>>(
    name: string,
    schema?: StandardSchemaV1<unknown, Payload>,
  ): void;
  /** Runs once per tenant before any handler, e.g. to create tables. Must be idempotent. */
  onTenantStart(handler: (ctx: PluginContext) => void | Promise<void>): void;
  /**
   * Takes the payments of the plugin's integrated tenders (ADR 0027). Once per plugin.
   * Added in plugin API 2.
   */
  payments(provider: PaymentProvider): void;
}

export type PluginDefinition = {
  /** Lowercase letters, digits and single hyphens, 2–40 characters, e.g. `acme-loyalty`. */
  id: string;
  name: LocalizedText;
  description?: LocalizedText;
  /** The plugin's own version (semver). */
  version: string;
  /** The `PLUGIN_API_VERSION` the plugin was written for. */
  apiVersion: number;
  settings?: readonly SettingField[];
  /** Items for the POS app; a function when they depend on settings. */
  contributes?: Contributions | ((settings: SettingValues) => Contributions);
  setup?: (api: PluginApi) => void | Promise<void>;
};
