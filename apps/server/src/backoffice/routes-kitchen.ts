import {
  archive,
  loadCatalog,
  loadStations,
  StationNameTakenError,
  saveStation,
  schema,
} from "@openkedai/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { bumpRevision } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { scopeOf } from "./routes-session";
import { requireSignedIn } from "./session";

const id = z.string().min(1).max(64);
const minutes = z.number().int().min(1).max(240);

const stationSchema = z
  .strictObject({
    id: id.optional(),
    name: z.string().trim().min(1).max(40),
    categoryIds: z.array(id).max(200),
    warnMinutes: minutes.optional(),
    lateMinutes: minutes.optional(),
    clearWhenPaid: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  })
  .refine((station) => (station.lateMinutes ?? 20) > (station.warnMinutes ?? 10), {
    message: "A ticket turns red after it turns amber",
    path: ["lateMinutes"],
  });

/**
 * Kitchen display stations (M11, ADR 0026). Every change bumps the catalog
 * revision, so screens and devices fetch it at once (ADR 0019).
 */
export function registerKitchenRoutes(app: FastifyInstance, office: Office): void {
  app.get("/api/admin/stations", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return { stations: await loadStations(who.tenant.db, scopeOf(who.tenant)) };
  });

  app.post("/api/admin/stations", async (request, reply) => {
    const body = parseBody(stationSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const scope = scopeOf(who.tenant);
    const { categories } = await loadCatalog(who.tenant.db, scope);
    if (body.categoryIds.some((categoryId) => !categories.some((c) => c.id === categoryId))) {
      return reply.code(400).send(fail("server.kitchen.noCategory"));
    }
    try {
      const saved = await saveStation(who.tenant.db, scope, body);
      await bumpRevision(who.tenant, office.live);
      return { id: saved };
    } catch (error) {
      if (!(error instanceof StationNameTakenError)) throw error;
      return reply.code(409).send(fail("server.kitchen.nameTaken", { name: body.name }));
    }
  });

  app.delete<{ Params: { id: string } }>("/api/admin/stations/:id", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    await archive(who.tenant.db, scopeOf(who.tenant), schema.kitchenStations, [request.params.id]);
    await bumpRevision(who.tenant, office.live);
    return { id: request.params.id, archived: true };
  });
}
