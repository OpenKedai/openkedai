import type { Event } from "@openkedai/core";
import type { z } from "zod";
import { eventSchema } from "./schemas";

/** Thrown when data is not a valid event; `issues` say what is wrong and where. */
export class EventValidationError extends Error {
  readonly issues: string[];

  constructor(error: z.ZodError) {
    const issues = error.issues.map(
      (issue) => `${issue.path.join(".") || "event"}: ${issue.message}`,
    );
    super(`Invalid event:\n${issues.map((issue) => `- ${issue}`).join("\n")}`);
    this.name = "EventValidationError";
    this.issues = issues;
  }
}

/** Validates untrusted data (from the network or an import) as an event. */
export function parseEvent(data: unknown): Event {
  const result = eventSchema.safeParse(data);
  if (!result.success) throw new EventValidationError(result.error);
  const event: Event = result.data;
  return event;
}
