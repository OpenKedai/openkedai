import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

/**
 * The back office and the kitchen display: Vite's built scripts and styles, fonts and favicon
 * from the hub itself, the hub's API and live WebSocket on the same origin, and `data:` or
 * `blob:` images (the DuitNow QR preview is a `data:` URL). Nothing from anywhere else, no inline
 * scripts or `<style>`, no plugins, no framing. The guest page keeps its own, stricter policy
 * (`GUEST_CSP`, ADR 0028).
 */
export function pageCsp(host: string | undefined): string {
  // CSP3 browsers count same-host ws:/wss: as 'self'; older Safari (old kitchen iPads) don't.
  const socket = host && /^[a-z0-9.-]+(?::\d+)?$|^\[[0-9a-f:.]+\](?::\d+)?$/i.test(host);
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    socket ? `connect-src 'self' ws://${host} wss://${host}` : "connect-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** API answers (JSON, CSV) are never documents: nothing may load from them or frame them. */
export const API_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Browser features none of the hub's pages use. */
export const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "bluetooth=()",
  "camera=()",
  "display-capture=()",
  "geolocation=()",
  "gyroscope=()",
  "hid=()",
  "magnetometer=()",
  "microphone=()",
  "midi=()",
  "payment=()",
  "serial=()",
  "usb=()",
].join(", ");

export type SecurityHeadersOptions = {
  /** `OPENKEDAI_SECURITY_HEADERS`; off leaves them to a proxy in front. */
  enabled: boolean;
};

/**
 * Security headers on everything the hub serves (no HSTS: a hub on a shop's network speaks plain
 * HTTP by design). A header a route already set wins, so the guest area keeps its own; plugin
 * routes under `/api/ext/` get no Content-Security-Policy or framing rule unless they set one,
 * so a plugin can still answer with a page of its own.
 */
export function registerSecurityHeaders(app: FastifyInstance, options: SecurityHeadersOptions) {
  if (!options.enabled) return;
  app.addHook("onSend", async (request, reply, payload) => {
    const path = request.url.split("?")[0] ?? "";
    if (path === "/guest" || path.startsWith("/guest/")) return payload;
    setIfAbsent(reply, "x-content-type-options", "nosniff");
    setIfAbsent(reply, "referrer-policy", "same-origin");
    setIfAbsent(reply, "permissions-policy", PERMISSIONS_POLICY);
    if (path.startsWith("/api/ext/")) return payload;
    setIfAbsent(reply, "x-frame-options", "DENY");
    setIfAbsent(reply, "content-security-policy", policyFor(request, reply));
    return payload;
  });
}

function policyFor(request: FastifyRequest, reply: FastifyReply): string {
  const type = String(reply.getHeader("content-type") ?? "");
  return type.startsWith("text/html") ? pageCsp(request.headers.host) : API_CSP;
}

function setIfAbsent(reply: FastifyReply, name: string, value: string): void {
  if (!reply.hasHeader(name)) reply.header(name, value);
}
