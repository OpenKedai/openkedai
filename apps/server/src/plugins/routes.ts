import type { ServerKey } from "@openkedai/i18n";
import { isPluginResponse, type RouteAccess, type RouteDefinition } from "@openkedai/plugin-sdk";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { fail } from "../messages";
import { SchemaError, validate } from "./context";
import type { PluginKernel } from "./kernel";

/**
 * Who a request is for and what it may do. M6a has no sign-in yet, so the
 * default lets only `public` routes through; M6b (paired devices) and M7
 * (owner sign-in) supply real checks, and a hosted fork can supply its own.
 */
export type RouteGuard = {
  /** The tenant a request is for, or undefined when there isn't one. */
  resolveTenant(request: FastifyRequest): string | undefined | Promise<string | undefined>;
  authorize(
    request: FastifyRequest,
    access: RouteAccess,
    tenantId: string,
  ): boolean | Promise<boolean>;
  /** Why a request was refused, when there is more to say than "Not allowed". */
  refusal?(request: FastifyRequest): ServerKey | undefined;
};

/** One tenant: that one. Several: none until a later milestone says how to choose. */
export function defaultGuard(tenantIds: () => Promise<readonly string[]>): RouteGuard {
  return {
    resolveTenant: async () => {
      const ids = await tenantIds();
      return ids.length === 1 ? ids[0] : undefined;
    },
    authorize: (_request, access) => access === "public",
  };
}

/**
 * Mounts every running plugin's routes under `/api/ext/<plugin id>`, and the
 * kernel's own: `GET /api/plugins` (status), `GET /api/plugins/extras` (POS
 * items for devices), `GET|PUT /api/plugins/:id/settings` and
 * `POST /api/plugins/:id/skip-failed-event`.
 */
export function mountPluginRoutes(app: FastifyInstance, kernel: PluginKernel, guard: RouteGuard) {
  const gate = async (request: FastifyRequest, reply: FastifyReply, access: RouteAccess) => {
    const tenantId = await guard.resolveTenant(request);
    if (tenantId === undefined) {
      await reply.code(404).send(fail("server.shop.none"));
      return undefined;
    }
    if (!(await guard.authorize(request, access, tenantId))) {
      await reply.code(401).send(fail(guard.refusal?.(request) ?? "server.notAllowed"));
      return undefined;
    }
    return tenantId;
  };

  for (const runtime of kernel.runtimes()) {
    const pluginId = runtime.definition.id;
    for (const route of runtime.routes) {
      app.route({
        method: route.method,
        url: `/api/ext/${pluginId}${route.path === "/" ? "" : route.path}`,
        handler: async (request, reply) => {
          const tenantId = await gate(request, reply, route.access ?? "owner");
          if (tenantId === undefined) return reply;
          const ctx = kernel.context(tenantId, pluginId);
          if (!ctx) return reply.code(503).send(fail("server.plugin.notRunning"));
          return runRoute(route, request, reply, ctx, pluginId);
        },
      });
    }
  }

  app.get("/api/plugins", async (request, reply) => {
    const tenantId = await gate(request, reply, "owner");
    if (tenantId === undefined) return reply;
    return { plugins: kernel.status(tenantId) };
  });

  app.get("/api/plugins/extras", async (request, reply) => {
    const tenantId = await gate(request, reply, "device");
    if (tenantId === undefined) return reply;
    return kernel.extras(tenantId);
  });

  app.get<{ Params: { id: string } }>("/api/plugins/:id/settings", async (request, reply) => {
    const tenantId = await gate(request, reply, "owner");
    if (tenantId === undefined) return reply;
    const settings = kernel.settingsOf(tenantId, request.params.id);
    return settings ?? reply.code(404).send(fail("server.plugin.notFound"));
  });

  app.put<{ Params: { id: string } }>("/api/plugins/:id/settings", async (request, reply) => {
    const tenantId = await gate(request, reply, "owner");
    if (tenantId === undefined) return reply;
    const body = request.body;
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return reply.code(400).send(fail("server.plugin.settingsObject"));
    }
    const result = kernel.saveSettings(
      tenantId,
      request.params.id,
      body as Record<string, unknown>,
    );
    if (!result) return reply.code(404).send(fail("server.plugin.notFound"));
    if ("problems" in result)
      return reply.code(400).send({ ...fail("server.plugin.invalidSettings"), ...result });
    return kernel.settingsOf(tenantId, request.params.id);
  });

  app.post<{ Params: { id: string } }>(
    "/api/plugins/:id/skip-failed-event",
    async (request, reply) => {
      const tenantId = await gate(request, reply, "owner");
      if (tenantId === undefined) return reply;
      return { skipped: await kernel.skipFailedEvent(tenantId, request.params.id) };
    },
  );
}

async function runRoute(
  route: RouteDefinition,
  request: FastifyRequest,
  reply: FastifyReply,
  ctx: NonNullable<ReturnType<PluginKernel["context"]>>,
  pluginId: string,
) {
  let body: unknown = request.body;
  try {
    body = await validate(route.body, request.body);
  } catch (error) {
    if (error instanceof SchemaError) {
      return reply.code(400).send({ ...fail("server.plugin.invalidBody"), issues: error.issues });
    }
    throw error;
  }
  try {
    const result = await route.handler(
      {
        params: request.params as Record<string, string>,
        query: request.query as Record<string, string | string[] | undefined>,
        body,
        headers: request.headers,
      },
      ctx,
    );
    if (isPluginResponse(result)) {
      return reply.code(result.status).headers(result.headers).send(result.body);
    }
    return result === undefined ? reply.code(204).send() : reply.send(result);
  } catch (error) {
    const status = httpErrorStatus(error);
    if (status !== undefined) {
      return reply.code(status).send({ error: (error as Error).message });
    }
    request.log.error({ plugin: pluginId, error: String(error) }, "Plugin route failed");
    return reply.code(500).send(fail("server.plugin.failed"));
  }
}

/**
 * The status of a `PluginHttpError`, recognised by shape: a plugin may bundle
 * its own copy of the SDK, so `instanceof` can't be trusted.
 */
function httpErrorStatus(error: unknown): number | undefined {
  if (!(error instanceof Error) || error.name !== "PluginHttpError") return undefined;
  const { status } = error as Error & { status?: unknown };
  return typeof status === "number" && status >= 400 && status <= 599 ? status : undefined;
}
