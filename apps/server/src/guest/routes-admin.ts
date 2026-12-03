import { type GuestSettings, loadFloor, loadGuestSettings, saveGuestSettings } from "@openkedai/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireSignedIn } from "../backoffice/session";
import { parseBody } from "../http-kit";
import { fail } from "../messages";
import type { Tenant } from "../tenants";
import { ensureGuestDevice } from "./accept";
import { type Guest, guestBaseUrl, guestPageUrl, scopeOf } from "./context";

const settingsSchema = z.strictObject({
  enabled: z.boolean().optional(),
  paused: z.boolean().optional(),
  autoAccept: z.boolean().optional(),
  openTablesOnly: z.boolean().optional(),
  showBill: z.boolean().optional(),
  codes: z.enum(["table", "sitting"]).optional(),
});

/** What the back office's QR ordering page shows. */
export type GuestAdminView = {
  settings: GuestSettings;
  /** The hub's `https://` address; null when it has none, and QR ordering can't be on. */
  publicUrl: string | null;
  /** Each table's permanent code, as the address its QR opens (null without an address). */
  tables: { id: string; name: string; areaId: string | null; url: string | null }[];
};

/**
 * QR ordering in the back office (ADR 0028), under `/api/admin/guest`: switch it on (owners
 * only, and only with an `https://` public address), the pause and other settings, each table's
 * QR, and replacing codes.
 */
export function registerGuestAdminRoutes(app: FastifyInstance, guest: Guest): void {
  const view = async (tenant: Tenant): Promise<GuestAdminView> => {
    const scope = scopeOf(tenant);
    const [settings, floor] = await Promise.all([
      loadGuestSettings(tenant.db, scope),
      loadFloor(tenant.db, scope),
    ]);
    const base = guestBaseUrl(guest.config.publicUrls);
    return {
      settings,
      publicUrl: base ?? null,
      tables: floor.tables.map((table) => ({
        id: table.id,
        name: table.name,
        areaId: table.areaId,
        url: base
          ? guestPageUrl(base, guest.tokens.tableToken(tenant.id, table.id, guest.now()))
          : null,
      })),
    };
  };

  app.get("/api/admin/guest", async (request, reply) => {
    const who = await requireSignedIn(request, reply, guest);
    return who ? view(who.tenant) : reply;
  });

  app.post("/api/admin/guest", async (request, reply) => {
    const body = parseBody(settingsSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, guest, {
      owner: body.enabled !== undefined,
    });
    if (!who) return reply;
    if (body.enabled && !guestBaseUrl(guest.config.publicUrls)) {
      return reply.code(409).send(fail("server.guest.needsHttps"));
    }
    if (body.enabled) await ensureGuestDevice(guest, who.tenant);
    await saveGuestSettings(who.tenant.db, scopeOf(who.tenant), body);
    request.log.info({ tenant: who.tenant.id, changes: body }, "QR ordering settings changed");
    guest.live.broadcast(who.tenant.id, { type: "guest" });
    return view(who.tenant);
  });

  app.post<{ Params: { id: string } }>(
    "/api/admin/guest/tables/:id/replace",
    async (request, reply) => {
      const who = await requireSignedIn(request, reply, guest);
      if (!who) return reply;
      const floor = await loadFloor(who.tenant.db, scopeOf(who.tenant));
      if (!floor.tables.some((table) => table.id === request.params.id)) {
        return reply.code(404).send(fail("server.guest.noTable"));
      }
      guest.tokens.replaceTable(who.tenant.id, request.params.id, guest.now());
      return view(who.tenant);
    },
  );

  app.post("/api/admin/guest/replace-all", async (request, reply) => {
    const who = await requireSignedIn(request, reply, guest);
    if (!who) return reply;
    guest.tokens.replaceAllTables(who.tenant.id, guest.now());
    return view(who.tenant);
  });
}
