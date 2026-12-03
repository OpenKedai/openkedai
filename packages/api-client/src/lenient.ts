import { relax } from "@openkedai/events";
import type { z } from "zod";

/**
 * A copy of `schema` that drops fields it doesn't know instead of refusing them, at every depth,
 * for reading a hub's answers (ADR 0033, ADR 0036). A newer hub may add a
 * column to catalog rows or a field to an answer; an app from the release before reads the
 * answer and ignores what it doesn't know. What it does know is checked as strictly as before,
 * refinements and transforms included. The schemas themselves stay strict, so the hub keeps
 * refusing unknown fields in what devices send it.
 */
export function lenient<S extends z.ZodType>(schema: S): S {
  return relax(schema, "drop");
}
