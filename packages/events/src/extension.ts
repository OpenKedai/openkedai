import {
  type AnyEvent,
  type ExtensionEvent,
  type ExtensionEventType,
  SCHEMA_VERSION,
} from "@openkedai/core";
import { monotonicFactory } from "ulid";
import { z } from "zod";
import { isoWithOffset } from "./create";
import { EventValidationError, parseEvent } from "./parse";
import { envelopeFields } from "./schemas";

/**
 * A plugin id (ADR 0018): lowercase letters, digits and single hyphens, 2–40
 * characters, for example `loyalty` or `acme-accounting`. No dots, so an event
 * type `ext.<plugin id>.<name>` splits unambiguously.
 */
export const PLUGIN_ID = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){1,39}$/;

/** The name part of an extension event type: `points_awarded`, `invoice.sent`. */
const EVENT_NAME = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;

/** Largest extension payload, as JSON, so a plugin can't bloat the log. */
export const MAX_EXTENSION_PAYLOAD_BYTES = 16 * 1024;

export function isPluginId(value: string): boolean {
  return PLUGIN_ID.test(value);
}

/** `ext.<plugin id>.<name>`, checked. */
export function extensionEventType(pluginId: string, name: string): ExtensionEventType {
  if (!isPluginId(pluginId)) throw new Error(`Invalid plugin id "${pluginId}"`);
  if (!EVENT_NAME.test(name) || name.length > 60) throw new Error(`Invalid event name "${name}"`);
  return `ext.${pluginId}.${name}`;
}

/** The plugin that defined an extension event type, or undefined for a core type. */
export function pluginIdOf(type: string): string | undefined {
  const match = /^ext\.([^.]+)\./.exec(type);
  return match?.[1];
}

function isExtensionType(type: string): boolean {
  const pluginId = pluginIdOf(type);
  if (pluginId === undefined || !isPluginId(pluginId)) return false;
  const name = type.slice(`ext.${pluginId}.`.length);
  return EVENT_NAME.test(name) && name.length <= 60;
}

/** UTF-8 length of the payload as JSON, without TextEncoder (not in every runtime's types). */
export function payloadSize(payload: Record<string, unknown>): number {
  let bytes = 0;
  for (const char of JSON.stringify(payload)) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export const extensionEventSchema = z.strictObject({
  ...envelopeFields,
  type: z
    .string()
    .refine(isExtensionType, "Expected ext.<plugin id>.<name>")
    .transform((type) => type as ExtensionEventType),
  // Extension events never belong to an order; they refer to orders in their payload.
  orderId: z.undefined().optional(),
  payload: z
    .record(z.string(), z.unknown())
    .refine(
      (payload) => payloadSize(payload) <= MAX_EXTENSION_PAYLOAD_BYTES,
      `Payload is larger than ${MAX_EXTENSION_PAYLOAD_BYTES} bytes`,
    ),
});

/** Validates untrusted data as a core event or a plugin's extension event. */
export function parseAnyEvent(data: unknown): AnyEvent {
  const type = (data as { type?: unknown } | null)?.type;
  if (typeof type !== "string" || !type.startsWith("ext.")) return parseEvent(data);
  const result = extensionEventSchema.safeParse(data);
  if (!result.success) throw new EventValidationError(result.error);
  return result.data as ExtensionEvent;
}

export type ExtensionEventSource = {
  tenantId: string;
  outletId: string;
  /** Who writes the events, e.g. `plugin:loyalty`; it numbers its own events. */
  deviceId: string;
  /** Returns the writer's next sequence number (1, 2, 3…); the caller persists it. */
  nextDeviceSeq: () => number;
  now?: () => Date;
};

export type CreateExtensionEvent = (
  type: ExtensionEventType,
  payload: Record<string, unknown>,
  meta: { staffId: string; outletId?: string },
) => ExtensionEvent;

/**
 * Like `createEventFactory`, for extension events. The envelope and size are
 * checked here; the plugin's own payload schema is checked by the caller.
 */
export function createExtensionEventFactory(source: ExtensionEventSource): CreateExtensionEvent {
  const now = source.now ?? (() => new Date());
  const ulid = monotonicFactory();
  return (type, payload, meta) => {
    const candidate = {
      id: "00000000000000000000000000",
      type,
      schemaVersion: SCHEMA_VERSION,
      tenantId: source.tenantId,
      outletId: meta.outletId ?? source.outletId,
      deviceId: source.deviceId,
      staffId: meta.staffId,
      deviceSeq: 1,
      occurredAt: isoWithOffset(new Date(0)),
      payload,
    };
    // Check before taking a sequence number, so a rejected event leaves no gap.
    const checked = extensionEventSchema.safeParse(candidate);
    if (!checked.success) throw new EventValidationError(checked.error);
    const at = now();
    return parseAnyEvent({
      ...candidate,
      id: ulid(at.getTime()),
      deviceSeq: source.nextDeviceSeq(),
      occurredAt: isoWithOffset(at),
    }) as ExtensionEvent;
  };
}
