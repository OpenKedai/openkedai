import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { type Guest, type GuestOptions, serialQueue } from "./context";
import { guestLimiters } from "./limits";
import { registerGuestAdminRoutes } from "./routes-admin";
import { registerGuestRoutes } from "./routes-guest";
import { registerGuestStaffRoutes } from "./routes-staff";
import { GuestTokens } from "./tokens";

export { GUEST_DEVICE_ID, type Guest, type GuestOptions } from "./context";
export { GUEST_CODE_HEADER } from "./routes-guest";

/**
 * The page and its API may talk only to the hub that served them: no outside scripts, fonts,
 * images or analytics, no framing, and no address sent on as a referrer (ADR 0028).
 */
export const GUEST_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * QR table ordering (M13, ADR 0028): the customer area under `/guest/` (the page and its API),
 * its device routes for the POS and its back office routes. Call before `app.listen()`.
 */
export function setUpGuest(app: FastifyInstance, options: GuestOptions): Guest {
  const guest: Guest = {
    ...options,
    now: options.now ?? (() => new Date()),
    tokens: new GuestTokens(
      options.registry.sqlite,
      join(options.config.dataDir, "guest-codes.key"),
    ),
    limits: guestLimiters(options.clock),
    serially: serialQueue(),
  };
  app.addHook("onSend", async (request, reply, payload) => {
    const path = request.url.split("?")[0] ?? "";
    if (path !== "/guest" && !path.startsWith("/guest/")) return payload;
    reply.header("content-security-policy", GUEST_CSP);
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
    reply.header("cross-origin-resource-policy", "same-origin");
    if (path.startsWith("/guest/api/")) reply.header("cache-control", "no-store");
    return payload;
  });
  registerGuestRoutes(app, guest);
  registerGuestStaffRoutes(app, guest);
  registerGuestAdminRoutes(app, guest);
  return guest;
}
