import type { FastifyReply } from "fastify";
import type { z } from "zod";
import { fail } from "./messages";

/** Parses a request body, or answers 400 with what is wrong and returns undefined. */
export function parseBody<S extends z.ZodType>(
  schema: S,
  body: unknown,
  reply: FastifyReply,
): z.output<S> | undefined {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const issues = result.error.issues
    .slice(0, 10)
    .map((i) => `${i.path.join(".") || "body"}: ${i.message}`);
  void reply.code(400).send({ ...fail("server.invalidRequest"), issues });
  return undefined;
}

/** Counts wrong codes and passwords per key (an address, an email), to slow down guessing. */
export class AttemptLimiter {
  private readonly failures = new Map<string, { count: number; until: number }>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  allow(key: string): boolean {
    const entry = this.failures.get(key);
    if (!entry || entry.until < Date.now()) return true;
    return entry.count < this.limit;
  }

  fail(key: string): void {
    const entry = this.failures.get(key);
    if (!entry || entry.until < Date.now()) {
      this.failures.set(key, { count: 1, until: Date.now() + this.windowMs });
    } else {
      entry.count += 1;
    }
  }
}

/** Answers 429 when a key has too many failures. */
export async function tooManyTries(reply: FastifyReply): Promise<FastifyReply> {
  return reply.code(429).send(fail("server.tooManyTries"));
}
