import {
  archive,
  loadFloor,
  saveArea,
  saveTable,
  schema,
  TableNameTakenError,
  tablesInArea,
} from "@openkedai/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { bumpRevision } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { scopeOf } from "./routes-session";
import { requireSignedIn, type SignedIn } from "./session";

const id = z.string().min(1).max(64);

const areaSchema = z.strictObject({
  id: id.optional(),
  name: z.string().trim().min(1).max(100),
  sortOrder: z.number().int().optional(),
});

const tableSchema = z.strictObject({
  id: id.optional(),
  areaId: id.nullable(),
  name: z.string().trim().min(1).max(20),
  seats: z.number().int().min(1).max(99).optional(),
  sortOrder: z.number().int().optional(),
});

/**
 * The floor plan (M10, ADR 0025): areas and the tables in them. Every change
 * bumps the catalog revision, so devices fetch it at once (ADR 0019).
 */
export function registerFloorRoutes(app: FastifyInstance, office: Office): void {
  /** Runs a change for a signed-in owner or manager, then tells the devices. */
  const change = async <T>(
    request: FastifyRequest,
    reply: FastifyReply,
    run: (who: SignedIn) => Promise<T | FastifyReply>,
  ) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const result = await run(who);
    if (result !== reply) await bumpRevision(who.tenant, office.live);
    return result;
  };

  app.get("/api/admin/floor", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return loadFloor(who.tenant.db, scopeOf(who.tenant));
  });

  app.post("/api/admin/areas", async (request, reply) => {
    const body = parseBody(areaSchema, request.body, reply);
    if (!body) return reply;
    return change(request, reply, async (who) => ({
      id: await saveArea(who.tenant.db, scopeOf(who.tenant), body),
    }));
  });

  app.post("/api/admin/tables", async (request, reply) => {
    const body = parseBody(tableSchema, request.body, reply);
    if (!body) return reply;
    return change(request, reply, async (who) => {
      const scope = scopeOf(who.tenant);
      if (body.areaId !== null) {
        const { areas } = await loadFloor(who.tenant.db, scope);
        if (!areas.some((area) => area.id === body.areaId)) {
          return reply.code(400).send(fail("server.floor.noArea"));
        }
      }
      try {
        return { id: await saveTable(who.tenant.db, scope, body) };
      } catch (error) {
        if (!(error instanceof TableNameTakenError)) throw error;
        return reply.code(409).send(fail("server.floor.tableNameTaken", { name: body.name }));
      }
    });
  });

  app.delete<{ Params: { id: string } }>("/api/admin/areas/:id", async (request, reply) =>
    change(request, reply, async (who) => {
      const scope = scopeOf(who.tenant);
      if ((await tablesInArea(who.tenant.db, scope, request.params.id)) > 0) {
        return reply.code(409).send(fail("server.floor.areaHasTables"));
      }
      await archive(who.tenant.db, scope, schema.areas, [request.params.id]);
      return { id: request.params.id, archived: true };
    }),
  );

  // Archived, not deleted: orders keep the table's name as it was.
  app.delete<{ Params: { id: string } }>("/api/admin/tables/:id", async (request, reply) =>
    change(request, reply, async (who) => {
      await archive(who.tenant.db, scopeOf(who.tenant), schema.diningTables, [request.params.id]);
      return { id: request.params.id, archived: true };
    }),
  );
}
