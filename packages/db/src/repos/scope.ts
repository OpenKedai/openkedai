import { monotonicFactory } from "ulid";

/** The tenant and outlet a repository works in. */
export type Scope = { tenantId: string; outletId: string };

const ulid = monotonicFactory();

/** A new ULID for a row. */
export function newId(): string {
  return ulid();
}

export function now(): string {
  return new Date().toISOString();
}
