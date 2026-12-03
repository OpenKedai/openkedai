import { guestRequestsIn, loadFloor, loadGuestSettings, saveGuestSettings } from "@openkedai/db";
import {
  type GuestAcceptResult,
  type GuestStatus,
  guestDecisionSchema,
  guestPauseSchema,
  type SittingCode,
  sittingCodeRequestSchema,
} from "@openkedai/sync";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { parseBody } from "../http-kit";
import { requireDevice } from "../hub/auth";
import { fail } from "../messages";
import type { Tenant } from "../tenants";
import { acceptRequest, rejectRequest } from "./accept";
import { type Guest, guestBaseUrl, guestPageUrl, scopeOf } from "./context";
import { expireRequests, seatFromStaff } from "./parties";
import { staffRequestView } from "./views";

/** How long automatically accepted requests stay listed, for the devices that print them. */
const AUTO_LISTED_MS = 30 * 60_000;

/**
 * QR ordering for paired devices (ADR 0028), under `/api/guest`: the requests waiting for staff,
 * accepting and rejecting them, the pause switch, and codes printed for a sitting. Like every
 * device call, the app decides which staff may do what (ADR 0019).
 */
export function registerGuestStaffRoutes(app: FastifyInstance, guest: Guest): void {
  const shopOf = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<Tenant | undefined> => {
    const device = await requireDevice(request, reply, guest.registry);
    if (!device) return undefined;
    const tenant = await guest.tenants.get(device.tenantId);
    if (!tenant) await reply.code(404).send(fail("server.device.shopNotHere"));
    return tenant;
  };

  const status = async (tenant: Tenant): Promise<GuestStatus> => {
    const scope = scopeOf(tenant);
    if (await expireRequests(guest, tenant)) guest.live.broadcast(tenant.id, { type: "guest" });
    const [settings, floor, waiting, accepted] = await Promise.all([
      loadGuestSettings(tenant.db, scope),
      loadFloor(tenant.db, scope),
      guestRequestsIn(tenant.db, scope, ["waiting"]),
      guestRequestsIn(
        tenant.db,
        scope,
        ["accepted"],
        new Date(guest.now().getTime() - AUTO_LISTED_MS).toISOString(),
      ),
    ]);
    const names = new Map(floor.tables.map((table) => [table.id, table.name]));
    return {
      available: settings.enabled && guestBaseUrl(guest.config.publicUrls) !== undefined,
      enabled: settings.enabled,
      paused: settings.paused,
      autoAccept: settings.autoAccept,
      codes: settings.codes,
      waiting: waiting.map((request) => staffRequestView(request, names)),
      autoAccepted: accepted
        .filter((request) => request.auto)
        .map((request) => staffRequestView(request, names)),
    };
  };

  app.get("/api/guest", async (request, reply) => {
    const tenant = await shopOf(request, reply);
    return tenant ? status(tenant) : reply;
  });

  app.post<{ Params: { id: string } }>("/api/guest/requests/:id/accept", async (request, reply) => {
    const tenant = await shopOf(request, reply);
    if (!tenant) return reply;
    const body = parseBody(guestDecisionSchema, request.body, reply);
    if (!body) return reply;
    const result = await guest.serially(tenant.id, () =>
      acceptRequest(guest, tenant, request.params.id, body.staffId),
    );
    if (typeof result === "string") return reply.code(problemStatus(result)).send(fail(result));
    const floor = await loadFloor(tenant.db, scopeOf(tenant));
    const names = new Map(floor.tables.map((table) => [table.id, table.name]));
    return {
      request: staffRequestView(result.request, names),
      orderId: result.orderId,
      events: result.events,
    } satisfies GuestAcceptResult;
  });

  app.post<{ Params: { id: string } }>("/api/guest/requests/:id/reject", async (request, reply) => {
    const tenant = await shopOf(request, reply);
    if (!tenant) return reply;
    const body = parseBody(guestDecisionSchema, request.body, reply);
    if (!body) return reply;
    const result = await guest.serially(tenant.id, () =>
      rejectRequest(guest, tenant, request.params.id, body.staffId),
    );
    if (typeof result === "string") return reply.code(problemStatus(result)).send(fail(result));
    return { id: result.id, status: result.status };
  });

  app.post("/api/guest/pause", async (request, reply) => {
    const tenant = await shopOf(request, reply);
    if (!tenant) return reply;
    const body = parseBody(guestPauseSchema, request.body, reply);
    if (!body) return reply;
    await saveGuestSettings(tenant.db, scopeOf(tenant), { paused: body.paused });
    guest.live.broadcast(tenant.id, { type: "guest" });
    return status(tenant);
  });

  app.post("/api/guest/sittings", async (request, reply) => {
    const tenant = await shopOf(request, reply);
    if (!tenant) return reply;
    const body = parseBody(sittingCodeRequestSchema, request.body, reply);
    if (!body) return reply;
    const settings = await loadGuestSettings(tenant.db, scopeOf(tenant));
    const base = guestBaseUrl(guest.config.publicUrls);
    if (!settings.enabled || !base) return reply.code(409).send(fail("server.guest.off"));
    if (settings.codes !== "sitting") {
      return reply.code(409).send(fail("server.guest.notSittingCodes"));
    }
    const table = (await loadFloor(tenant.db, scopeOf(tenant))).tables.find(
      (candidate) => candidate.id === body.tableId,
    );
    if (!table) return reply.code(404).send(fail("server.guest.noTable"));
    const party = await guest.serially(tenant.id, () =>
      seatFromStaff(guest, tenant, table, body.newGuests ?? false),
    );
    const token = guest.tokens.issueSitting(tenant.id, party.id, guest.now());
    request.log.info({ tenant: tenant.id, table: table.id }, "Sitting code printed");
    guest.live.broadcast(tenant.id, { type: "guest" });
    return {
      url: guestPageUrl(base, token),
      tableName: table.name,
      partyId: party.id,
      autoAccept: settings.autoAccept,
    } satisfies SittingCode;
  });
}

function problemStatus(problem: string): number {
  return problem === "server.guest.requestNotFound" ? 404 : 409;
}
