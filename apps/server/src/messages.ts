import {
  acceptLanguageTags,
  createTranslator,
  en,
  matchLocale,
  type Params,
  type ServerKey,
} from "@openkedai/i18n";
import type { FastifyInstance, FastifyRequest } from "fastify";

/**
 * An error answer by catalog key (ADR 0021): `reply.send(fail("server.device.notFound"))`.
 * The hub turns the key into words in the language the request asks for.
 */
export function fail(key: ServerKey, params?: Params): { error: ServerKey; errorParams?: Params } {
  return params ? { error: key, errorParams: params } : { error: key };
}

/** The language a request asks for with `Accept-Language`, English if none of ours. */
export function requestLocale(request: FastifyRequest) {
  return matchLocale(acceptLanguageTags(request.headers["accept-language"])) ?? "en";
}

/** Translates `fail()` answers just before they are sent. */
export function registerMessages(app: FastifyInstance): void {
  app.addHook("preSerialization", async (request, _reply, payload) => {
    if (typeof payload !== "object" || payload === null || !("error" in payload)) return payload;
    const { error, errorParams, ...rest } = payload as {
      error: unknown;
      errorParams?: Params;
    };
    if (typeof error !== "string" || !error.startsWith("server.") || !(error in en)) return payload;
    const t = createTranslator(requestLocale(request));
    return { error: t(error as ServerKey, errorParams), ...rest };
  });
}
