import { type AttemptState, attemptStateAfter, type PaymentOutcome } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { createAttempt, loadAttempt, type StoredAttempt, updateAttempt } from "@openkedai/db";
import type { PaymentProvider, PaymentRequest, PluginContext } from "@openkedai/plugin-sdk";
import { type PaymentReply, paymentOutcomeSchema, paymentStartSchema } from "@openkedai/sync";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { parseBody } from "../http-kit";
import { fail } from "../messages";
import type { PluginKernel } from "../plugins";
import type { Tenant, TenantSpace } from "../tenants";
import { requireDevice } from "./auth";
import type { HubRegistry } from "./registry";

/**
 * How long the hub waits for a provider before answering `unknown`; the device asks again.
 * Shorter than a device's wait for the hub (15 s), so the device hears it.
 */
export const PROVIDER_TIMEOUT_MS = 10_000;

type Options = {
  registry: HubRegistry;
  tenants: TenantSpace;
  kernel: PluginKernel;
  /** For tests. */
  providerTimeoutMs?: number;
};

/** What the hub stores about an attempt: the provider's answer and its id for the payment. */
type Stored = PaymentOutcome & { providerRef?: string };

/**
 * Integrated payments relayed to the plugin that takes them (ADR 0027): `POST /api/payments`
 * starts one (or answers where it stands, if the device asks again), `GET
 * /api/payments/:id` asks how it stands, `POST /api/payments/:id/cancel` gives up. A device
 * sees only its own attempts. The hub keeps a record of each, so a provider is never asked
 * to start the same attempt twice.
 */
export function registerPayments(app: FastifyInstance, options: Options): void {
  const timeoutMs = options.providerTimeoutMs ?? PROVIDER_TIMEOUT_MS;

  const context = async (request: FastifyRequest, reply: FastifyReply) => {
    const device = await requireDevice(request, reply, options.registry);
    if (!device) return undefined;
    const tenant = await options.tenants.get(device.tenantId);
    if (!tenant) {
      await reply.code(404).send(fail("server.device.shopNotHere"));
      return undefined;
    }
    return { device, tenant };
  };

  /** Asks the provider, turning a throw, a timeout or a malformed answer into `unknown`. */
  const ask = async (
    call: (provider: PaymentProvider, request: PaymentRequest, ctx: PluginContext) => unknown,
    tenant: Tenant,
    attempt: StoredAttempt,
  ): Promise<PaymentOutcome> => {
    const found = options.kernel.paymentProvider(tenant.id, attempt.tenderId);
    if (!found) return { state: "unknown", reason: "The payment type is not available" };
    const previous = attempt.outcome as Stored | undefined;
    const request: PaymentRequest = {
      attemptId: attempt.id,
      tenderId: found.tenderId,
      orderId: attempt.orderId,
      amount: attempt.amount,
      currency: malaysia.currency.code,
      ...(previous?.providerRef && { ref: previous.providerRef }),
    };
    let timer: NodeJS.Timeout | undefined;
    try {
      const answer = await Promise.race([
        Promise.resolve(call(found.provider, request, found.ctx)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("The provider didn't answer")), timeoutMs);
        }),
      ]);
      const parsed = paymentOutcomeSchema.safeParse(answer);
      if (parsed.success) return parsed.data;
      app.log.warn({ issues: parsed.error.issues }, "A payment provider's answer is malformed");
      return { state: "unknown", reason: "The provider's answer was malformed" };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      app.log.warn({ attempt: attempt.id, reason }, "Payment provider failed");
      return { state: "unknown", reason: reason.slice(0, 500) };
    } finally {
      clearTimeout(timer);
    }
  };

  /** Stores an answer and replies with it. */
  const settle = async (
    tenant: Tenant,
    attempt: StoredAttempt,
    answer: PaymentOutcome,
  ): Promise<PaymentReply> => {
    const previous = attempt.outcome as Stored | undefined;
    // A provider sends its QR only in its answer to the start: keep it while the payment waits,
    // so a checkout that only asks how it stands (opened again, or after a restart) shows it.
    const kept = previous?.state === "pending" ? previous.display : undefined;
    const outcome: PaymentOutcome =
      answer.state === "pending" && !answer.display && kept ? { ...answer, display: kept } : answer;
    const providerRef = ("ref" in outcome && outcome.ref) || previous?.providerRef || undefined;
    const state: AttemptState = attemptStateAfter(attempt.state, outcome);
    // An `unknown` answer changes nothing: keep the last real one.
    const stored: Stored =
      outcome.state === "unknown" && previous
        ? previous
        : { ...outcome, ...(providerRef && { providerRef }) };
    await updateAttempt(tenant.db, attempt.id, state, stored);
    return { attemptId: attempt.id, state, outcome };
  };

  const current = async (tenant: Tenant, attempt: StoredAttempt): Promise<PaymentReply> => {
    if (attempt.state !== "pending") {
      const { providerRef: _, ...outcome } = (attempt.outcome ?? { state: "unknown" }) as Stored;
      return { attemptId: attempt.id, state: attempt.state, outcome: outcome as PaymentOutcome };
    }
    return settle(tenant, attempt, await ask((p, r, c) => p.status(r, c), tenant, attempt));
  };

  const owned = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
  ) => {
    const found = await context(request, reply);
    if (!found) return undefined;
    const attempt = await loadAttempt(found.tenant.db, request.params.id);
    if (!attempt || attempt.deviceId !== found.device.deviceId) {
      await reply.code(404).send(fail("server.payments.noAttempt"));
      return undefined;
    }
    return { ...found, attempt };
  };

  app.post("/api/payments", async (request, reply) => {
    const body = parseBody(paymentStartSchema, request.body, reply);
    if (!body) return reply;
    const found = await context(request, reply);
    if (!found) return reply;
    const { device, tenant } = found;
    const existing = await loadAttempt(tenant.db, body.attemptId);
    if (existing) {
      if (existing.deviceId !== device.deviceId) {
        return reply.code(409).send(fail("server.payments.noAttempt"));
      }
      return current(tenant, existing);
    }
    const tender = options.kernel
      .extras(tenant.id)
      .tenders.find((candidate) => candidate.id === body.tenderId && candidate.integrated);
    if (!tender) return reply.code(404).send(fail("server.payments.noTender"));
    const attempt = await createAttempt(
      tenant.db,
      { tenantId: tenant.id, outletId: tenant.outletId },
      {
        id: body.attemptId,
        orderId: body.orderId,
        tenderId: body.tenderId,
        tenderName: typeof tender.name === "string" ? tender.name : tender.name.en,
        method: tender.method,
        amount: body.amount as StoredAttempt["amount"],
        state: "pending",
        deviceId: device.deviceId,
        staffId: device.deviceId,
      },
    );
    return settle(tenant, attempt, await ask((p, r, c) => p.start(r, c), tenant, attempt));
  });

  app.get<{ Params: { id: string } }>("/api/payments/:id", async (request, reply) => {
    const found = await owned(request, reply);
    if (!found) return reply;
    return current(found.tenant, found.attempt);
  });

  app.post<{ Params: { id: string } }>("/api/payments/:id/cancel", async (request, reply) => {
    const found = await owned(request, reply);
    if (!found) return reply;
    const { tenant, attempt } = found;
    if (attempt.state !== "pending") return current(tenant, attempt);
    return settle(tenant, attempt, await ask((p, r, c) => p.cancel(r, c), tenant, attempt));
  });
}
