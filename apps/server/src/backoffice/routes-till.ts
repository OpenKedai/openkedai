import { HUB_SEGMENT, nextGeneratedCode } from "@openkedai/core";
import { outletCodes } from "@openkedai/db";
import { adminDisplayPairingRequestSchema } from "@openkedai/sync";
import type { FastifyInstance } from "fastify";
import { parseBody } from "../http-kit";
import { displayPairingCode, isTill } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { scopeOf, webAddresses } from "./routes-session";
import { requireSignedIn } from "./session";

/**
 * The back office's side of the till features: pairing a customer display with a till (ADR
 * 0041) and the next shop-made barcode for an item (ADR 0042).
 */
export function registerTillRoutes(app: FastifyInstance, office: Office): void {
  app.post("/api/admin/display/pairing", async (request, reply) => {
    const body = parseBody(adminDisplayPairingRequestSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    if (!(await isTill(who.tenant, body.registerId, office.registry))) {
      return reply.code(404).send(fail("server.display.noSuchRegister"));
    }
    // The address this page was opened at comes first: it is known to reach the hub.
    const host = request.headers.host;
    const here =
      host && !/^(localhost|127\.|\[::1\])/.test(host)
        ? `${request.protocol}://${host}`
        : undefined;
    const addresses = [...new Set([...(here ? [here] : []), ...webAddresses(office)])];
    return displayPairingCode(
      office.registry,
      who.tenant.id,
      body.registerId,
      addresses,
      office.now(),
    );
  });

  // The hub's own segment (000): the back office never collides with a till's codes. Nothing is
  // kept: saving the item refuses the code if another took it meanwhile, and Generate runs again.
  app.post("/api/admin/products/next-code", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const codes = await outletCodes(who.tenant.db, scopeOf(who.tenant));
    return { code: nextGeneratedCode(HUB_SEGMENT, codes) };
  });
}
