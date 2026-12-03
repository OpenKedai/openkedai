import type { AttemptState, PaymentAttempt, PaymentOutcome } from "@openkedai/core";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { SqliteDatabase } from "../event-store/drizzle";
import { paymentAttempts, tenders } from "../schema";
import { newId, now, type Scope } from "./scope";

export type TenderType = typeof tenders.$inferSelect;

/** The owner's payment types (M12), sorted, archived ones left out. */
export async function loadTenders(db: SqliteDatabase, scope: Scope): Promise<TenderType[]> {
  return db
    .select()
    .from(tenders)
    .where(activeTenders(scope))
    .orderBy(asc(tenders.sortOrder), asc(tenders.name));
}

export type TenderInput = {
  id?: string;
  name: string;
  method: TenderType["method"];
  reference?: TenderType["reference"];
  last4?: TenderType["last4"];
  sortOrder?: number;
};

/** Two payment types can't share a name in one outlet: the cashier picks them by name. */
export class TenderNameTakenError extends Error {
  constructor(name: string) {
    super(`There is already a payment type called ${name}`);
    this.name = "TenderNameTakenError";
  }
}

export async function saveTender(
  db: SqliteDatabase,
  scope: Scope,
  input: TenderInput,
): Promise<string> {
  const id = input.id ?? newId();
  const name = input.name.trim();
  if (name === "" || name.length > 60) throw new RangeError("A name has 1 to 60 characters");
  const [taken] = await db
    .select({ id: tenders.id })
    .from(tenders)
    .where(
      and(activeTenders(scope), ne(tenders.id, id), sql`lower(${tenders.name}) = lower(${name})`),
    )
    .limit(1);
  if (taken) throw new TenderNameTakenError(name);
  const values = {
    name,
    method: input.method,
    reference: input.reference ?? "none",
    last4: input.last4 ?? "none",
    sortOrder: input.sortOrder ?? 0,
    archivedAt: null,
  };
  await db
    .insert(tenders)
    .values({ id, ...scope, ...values, updatedAt: now() })
    .onConflictDoUpdate({
      target: tenders.id,
      set: { ...values, version: sql`${tenders.version} + 1`, updatedAt: now() },
    });
  return id;
}

function activeTenders(scope: Scope) {
  return and(
    eq(tenders.tenantId, scope.tenantId),
    eq(tenders.outletId, scope.outletId),
    isNull(tenders.archivedAt),
  );
}

/** A payment attempt as stored, with who started it and when (ADR 0027). */
export type StoredAttempt = PaymentAttempt & {
  deviceId: string;
  staffId: string;
  createdAt: string;
  updatedAt: string;
};

type AttemptRow = typeof paymentAttempts.$inferSelect;

/** Writes a new attempt before anything is asked of the provider. Its id must be new. */
export async function createAttempt(
  db: SqliteDatabase,
  scope: Scope,
  attempt: Omit<StoredAttempt, "createdAt" | "updatedAt" | "outcome">,
): Promise<StoredAttempt> {
  const at = now();
  await db.insert(paymentAttempts).values({
    ...scope,
    id: attempt.id,
    deviceId: attempt.deviceId,
    staffId: attempt.staffId,
    orderId: attempt.orderId,
    partId: attempt.partId ?? null,
    tenderId: attempt.tenderId,
    tenderName: attempt.tenderName,
    method: attempt.method,
    amount: attempt.amount,
    shiftId: attempt.shiftId ?? null,
    state: attempt.state,
    createdAt: at,
    updatedAt: at,
  });
  return { ...attempt, createdAt: at, updatedAt: at };
}

/** Saves an attempt's new state and the answer that led to it. */
export async function updateAttempt(
  db: SqliteDatabase,
  id: string,
  state: AttemptState,
  outcome?: PaymentOutcome,
): Promise<void> {
  await db
    .update(paymentAttempts)
    .set({
      state,
      ...(outcome && { outcome: outcome as Record<string, unknown> }),
      updatedAt: now(),
    })
    .where(eq(paymentAttempts.id, id));
}

export async function loadAttempt(
  db: SqliteDatabase,
  id: string,
): Promise<StoredAttempt | undefined> {
  const [row] = await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, id));
  return row && fromRow(row);
}

/** Attempts not settled yet (pending, or approved but not recorded), oldest first. */
export async function openAttempts(db: SqliteDatabase, orderId?: string): Promise<StoredAttempt[]> {
  const rows = await db
    .select()
    .from(paymentAttempts)
    .where(
      and(
        inArray(paymentAttempts.state, ["pending", "approved"]),
        orderId === undefined ? undefined : eq(paymentAttempts.orderId, orderId),
      ),
    )
    .orderBy(asc(paymentAttempts.createdAt), asc(paymentAttempts.id));
  return rows.map(fromRow);
}

function fromRow(row: AttemptRow): StoredAttempt {
  return {
    id: row.id,
    orderId: row.orderId,
    ...(row.partId !== null && { partId: row.partId }),
    tenderId: row.tenderId,
    tenderName: row.tenderName,
    method: row.method,
    amount: row.amount as StoredAttempt["amount"],
    ...(row.shiftId !== null && { shiftId: row.shiftId }),
    state: row.state as AttemptState,
    ...(row.outcome !== null && { outcome: row.outcome as PaymentOutcome }),
    deviceId: row.deviceId,
    staffId: row.staffId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
