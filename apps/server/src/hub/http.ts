import { createGunzip, gzipSync } from "node:zlib";
import {
  type ApiRange,
  HUB_API_VERSION,
  HUB_MIN_API_VERSION,
  versionMismatch,
} from "@openkedai/sync";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { fail } from "../messages";

/** Responses smaller than this aren't worth compressing. */
const GZIP_MIN_BYTES = 1024;

/** The API versions this hub serves (ADR 0035). */
export const SERVED_API = { apiVersion: HUB_API_VERSION, minApiVersion: HUB_MIN_API_VERSION };

/**
 * The API version a request speaks: its `x-openkedai-api` header, or this hub's
 * own for a request without one (a browser, a plugin's webhook). Once the hub
 * serves more than one version, a route that answers differently checks this.
 */
export function apiVersionOf(request: FastifyRequest): number {
  const sent = request.headers["x-openkedai-api"];
  return typeof sent === "string" ? Number(sent) : HUB_API_VERSION;
}

/**
 * Gzip both ways (ADR 0019): request bodies sent with `Content-Encoding: gzip`
 * are inflated before parsing (the body limit applies to the inflated size), and
 * larger JSON answers are compressed for clients that accept it.
 *
 * API versions (ADR 0035): a request whose `x-openkedai-api` header names a
 * version outside `SERVED_API` gets 426, a message saying which side to update,
 * and `update: "app" | "hub"`. A request without the header is served. The hub's
 * own description (`GET /api/hub`) is answered at any version, so a device can
 * always read the range and say itself what to update.
 */
export function registerHubHttp(app: FastifyInstance, served: ApiRange = SERVED_API): void {
  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/api/") || request.headers["x-openkedai-api"] === undefined) {
      return;
    }
    if (request.method === "GET" && request.url.split("?")[0] === "/api/hub") return;
    const update = versionMismatch(apiVersionOf(request), served);
    if (!update) return;
    const key = update === "hub" ? "server.version.updateHub" : "server.version.updateApp";
    return reply.code(426).send({ ...fail(key), update });
  });

  app.addHook("preParsing", async (request, _reply, payload) => {
    if (request.headers["content-encoding"] !== "gzip") return payload;
    delete request.headers["content-encoding"];
    delete request.headers["content-length"];
    const inflated = payload.pipe(createGunzip());
    payload.on("error", (error) => inflated.destroy(error));
    return inflated;
  });

  app.addHook("onSend", async (request, reply, payload) => {
    const accepts = String(request.headers["accept-encoding"] ?? "").includes("gzip");
    const type = String(reply.getHeader("content-type") ?? "");
    if (!accepts || !type.startsWith("application/json") || typeof payload !== "string")
      return payload;
    if (payload.length < GZIP_MIN_BYTES || reply.getHeader("content-encoding")) return payload;
    reply.header("content-encoding", "gzip");
    reply.removeHeader("content-length");
    return gzipSync(payload);
  });
}
