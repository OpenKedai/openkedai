import type { RouteAccess } from "@openkedai/plugin-sdk";
import type { FastifyReply, FastifyRequest } from "fastify";
import { fail } from "../messages";
import type { RouteGuard } from "../plugins";
import type { DeviceIdentity, HubRegistry } from "./registry";

/** The device behind a request's bearer token, if it is a paired device. */
export function deviceOf(
  request: FastifyRequest,
  registry: HubRegistry,
): DeviceIdentity | undefined {
  const token = bearerToken(request);
  return token ? registry.findDevice(token) : undefined;
}

function bearerToken(request: FastifyRequest): string {
  const header = request.headers.authorization;
  return typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
}

/** Answers 401 and returns undefined unless the request comes from a paired device. */
export async function requireDevice(
  request: FastifyRequest,
  reply: FastifyReply,
  registry: HubRegistry,
): Promise<DeviceIdentity | undefined> {
  const device = deviceOf(request, registry);
  if (!device) {
    const removed = registry.wasRemoved(bearerToken(request));
    await reply.code(401).send(fail(removed ? "server.device.removed" : "server.device.notPaired"));
    return undefined;
  }
  return device;
}

/** The shop a back office session is on, if the request has one (ADR 0020). */
export type SessionLookup = (request: FastifyRequest) => Promise<{ tenantId: string } | undefined>;

/**
 * The route guard for plugins on a hub, which may serve several shops. A paired
 * device's token, or a back office session, picks its shop; otherwise
 * `?shop=<tenant id>` does, or the only shop when there is one.
 * - `device`: a paired device of the shop;
 * - `staff`: a paired device or a signed-in owner or manager;
 * - `owner`: a signed-in owner or manager.
 */
export function hubGuard(registry: HubRegistry, session?: SessionLookup): RouteGuard {
  const sessionShop = async (request: FastifyRequest) => (await session?.(request))?.tenantId;
  return {
    resolveTenant: async (request) => {
      const device = deviceOf(request, registry);
      if (device) return device.tenantId;
      const signedIn = await sessionShop(request);
      if (signedIn) return signedIn;
      const ids = registry.tenantIds();
      const named = (request.query as { shop?: unknown } | undefined)?.shop;
      if (typeof named === "string") return ids.includes(named) ? named : undefined;
      return ids.length === 1 ? ids[0] : undefined;
    },
    authorize: async (request: FastifyRequest, access: RouteAccess, tenantId: string) => {
      if (access === "public") return true;
      const fromDevice = deviceOf(request, registry)?.tenantId === tenantId;
      if (access === "device") return fromDevice;
      const fromSession = (await sessionShop(request)) === tenantId;
      return access === "staff" ? fromDevice || fromSession : fromSession;
    },
    refusal: (request) =>
      registry.wasRemoved(bearerToken(request)) ? "server.device.removed" : undefined,
  };
}
