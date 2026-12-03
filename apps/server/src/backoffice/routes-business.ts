import { checkBusinessProfile, tidyBusinessProfile } from "@openkedai/country-my";
import { getOutletWithProfile, saveBusinessProfile } from "@openkedai/db";
import { businessProfileSchema } from "@openkedai/sync";
import type { FastifyInstance } from "fastify";
import { parseBody } from "../http-kit";
import { bumpRevision } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { requireSignedIn } from "./session";

/**
 * The legal entity for e-invoicing (MyInvois): what an e-invoice names as the supplier. Held by
 * the organization that owns the outlet (ADR 0033) and synced like the shop's settings, so a
 * device can build the same documents. Only an owner changes it, and only to a profile MyInvois
 * would accept.
 */
export function registerBusinessRoutes(app: FastifyInstance, office: Office): void {
  app.get("/api/admin/business", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const outlet = await getOutletWithProfile(who.tenant.db, who.tenant.outletId);
    if (!outlet) return reply.code(404).send(fail("server.notAllowed"));
    const profile = outlet.businessProfile ?? null;
    return {
      profile,
      phone: outlet.phone,
      taxRegistrationNumber: outlet.taxRegistrationNumber,
      problems: profile ? checkBusinessProfile(profile, outlet) : null,
    };
  });

  app.put("/api/admin/business", async (request, reply) => {
    const body = parseBody(businessProfileSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office, { owner: true });
    if (!who) return reply;
    const outlet = await getOutletWithProfile(who.tenant.db, who.tenant.outletId);
    if (!outlet) return reply.code(404).send(fail("server.notAllowed"));
    const profile = tidyBusinessProfile(body);
    const problems = checkBusinessProfile(profile, outlet);
    if (problems.length > 0) {
      return reply.code(400).send({ ...fail("server.business.invalid"), problems });
    }
    await saveBusinessProfile(who.tenant.db, outlet.id, profile);
    await bumpRevision(who.tenant, office.live);
    return {
      profile,
      phone: outlet.phone,
      taxRegistrationNumber: outlet.taxRegistrationNumber,
      problems,
    };
  });
}
