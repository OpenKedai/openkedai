import { archive, loadTenders, saveTender, schema, TenderNameTakenError } from "@openkedai/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { bumpRevision } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { scopeOf } from "./routes-session";
import { requireSignedIn } from "./session";

const ask = z.enum(["none", "optional", "required"]);

const tenderSchema = z.strictObject({
  id: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(60),
  method: z.enum(["card", "qr", "ewallet", "other"]),
  reference: ask.optional(),
  last4: ask.optional(),
  sortOrder: z.number().int().optional(),
});

/**
 * The owner's payment types (M12), e.g. "Maybank card". Every change bumps the catalog
 * revision, so devices fetch it at once (ADR 0019).
 */
export function registerTenderRoutes(app: FastifyInstance, office: Office): void {
  app.get("/api/admin/tenders", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return { tenders: await loadTenders(who.tenant.db, scopeOf(who.tenant)) };
  });

  app.post("/api/admin/tenders", async (request, reply) => {
    const body = parseBody(tenderSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    try {
      const saved = await saveTender(who.tenant.db, scopeOf(who.tenant), body);
      await bumpRevision(who.tenant, office.live);
      return { id: saved };
    } catch (error) {
      if (!(error instanceof TenderNameTakenError)) throw error;
      return reply.code(409).send(fail("server.tenders.nameTaken", { name: body.name }));
    }
  });

  app.delete<{ Params: { id: string } }>("/api/admin/tenders/:id", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    await archive(who.tenant.db, scopeOf(who.tenant), schema.tenders, [request.params.id]);
    await bumpRevision(who.tenant, office.live);
    return { id: request.params.id, archived: true };
  });
}
