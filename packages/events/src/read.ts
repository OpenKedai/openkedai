import { type AnyEvent, EVENT_TYPES, type EventType } from "@openkedai/core";
import { z } from "zod";
import { MAX_EXTENSION_PAYLOAD_BYTES, parseAnyEvent, payloadSize } from "./extension";
import { EventValidationError } from "./parse";
import { envelopeFields, id, readableEventSchema } from "./schemas";

const KNOWN = new Set<string>(EVENT_TYPES);

/** Dotted lowercase words, at least two: `order.tip_added`, `loyalty.points_earned`. */
const EVENT_TYPE = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;

/** An event of a type this release doesn't know: its envelope is checked, its payload kept. */
const unknownEventSchema = z.object({
  ...envelopeFields,
  type: z.string().max(80).regex(EVENT_TYPE, "Expected dotted lowercase words"),
  orderId: id.optional(),
  payload: z
    .record(z.string(), z.unknown())
    .refine(
      (payload) => payloadSize(payload) <= MAX_EXTENSION_PAYLOAD_BYTES,
      `Payload is larger than ${MAX_EXTENSION_PAYLOAD_BYTES} bytes`,
    ),
});

/**
 * Reads an event written by another device or the hub, which may run another release (ADR 0030).
 * Unlike `parseAnyEvent`, for events this side writes itself, it keeps payload fields it doesn't
 * know (they are stored and passed on as received), drops envelope fields it doesn't know,
 * accepts a higher `schemaVersion`, and keeps an event type it doesn't know if it is well formed.
 * Core's replays skip such types (`isKnownEventType`). Plugin events are read as before.
 */
export function readEvent(data: unknown): AnyEvent {
  const type = (data as { type?: unknown } | null)?.type;
  if (typeof type === "string" && type.startsWith("ext.")) return parseAnyEvent(data);
  const schema =
    typeof type === "string" && KNOWN.has(type)
      ? readableEventSchema(type as EventType)
      : unknownEventSchema;
  const result = schema.safeParse(data);
  if (!result.success) throw new EventValidationError(result.error);
  // An unknown type is typed as an event for storing and passing on; projections skip it.
  return result.data as AnyEvent;
}
