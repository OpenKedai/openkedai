/**
 * @openkedai/plugin-sdk (MIT)
 *
 * Everything a server plugin needs (ADR 0018). A plugin is a module whose
 * default export is `definePlugin({...})`:
 *
 *   import { definePlugin } from "@openkedai/plugin-sdk";
 *
 *   export default definePlugin({
 *     id: "hello",
 *     name: "Hello",
 *     version: "1.0.0",
 *     apiVersion: 2,
 *     setup(api) {
 *       api.onEvent("order.closed", (event, ctx) => ctx.log.info("closed", { id: event.orderId }));
 *     },
 *   });
 */
import type { PluginDefinition } from "./types";

export type * from "./contributions";
export type * from "./payments";
export type { StandardSchemaV1 } from "./standard-schema";
export type * from "./types";

/**
 * The plugin interface version. A server loads a plugin written for this version or an
 * older one it still supports; additions and breaking changes bump it.
 *
 * - 1: events, routes, settings, storage, jobs, POS items (ADR 0018);
 * - 2: payment providers (`api.payments`, integrated tenders; ADR 0027);
 * - 3: stock levels (`ctx.stock`, ADR 0040).
 */
export const PLUGIN_API_VERSION = 3;

/** Identity function that gives a plugin definition its types. */
export function definePlugin<const T extends PluginDefinition>(definition: T): T {
  return definition;
}

const RESPONSE = Symbol.for("openkedai.plugin.response");

export type PluginResponse = {
  readonly [RESPONSE]: true;
  status: number;
  body: unknown;
  headers: Readonly<Record<string, string>>;
};

/** A route result with a status and headers other than 200 JSON. */
export function respond(
  status: number,
  body?: unknown,
  headers: Record<string, string> = {},
): PluginResponse {
  return { [RESPONSE]: true, status, body, headers };
}

export function isPluginResponse(value: unknown): value is PluginResponse {
  return typeof value === "object" && value !== null && RESPONSE in value;
}

/** Throw from a route handler to answer with an error status and message. */
export class PluginHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "PluginHttpError";
    this.status = status;
  }
}
