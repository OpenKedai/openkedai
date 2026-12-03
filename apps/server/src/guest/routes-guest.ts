import {
  addGuestRequest,
  type DiningTable,
  type GuestSettings,
  getGuestRequest,
  getOutlet,
  guestRequestsIn,
  loadCatalog,
  loadFloor,
  loadGuestSettings,
  orderOpenedPayload,
  type Party,
  partyRequests,
  updateGuestRequest,
  updateParty,
} from "@openkedai/db";
import {
  GUEST_LIMITS,
  type GuestMenu,
  type GuestState,
  type GuestTable,
  guestOrderRequestSchema,
} from "@openkedai/sync";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { parseBody } from "../http-kit";
import { fail } from "../messages";
import type { Tenant } from "../tenants";
import { acceptRequest } from "./accept";
import { GUEST_DEVICE_ID, type Guest, guestBaseUrl, loadOrder, scopeOf } from "./context";
import { guestMenuItems, priceRequest } from "./menu";
import { currentParty, expireRequests, seatFromQr, sittingParty, tableOrders } from "./parties";
import type { GuestTokenKind } from "./tokens";
import { billView, requestView } from "./views";

/** The header a guest's page sends its code in (never a cookie, never the URL's path). */
export const GUEST_CODE_HEADER = "x-guest-code";

type Access = {
  tenant: Tenant;
  kind: GuestTokenKind;
  table: DiningTable;
  settings: GuestSettings;
  /** The party a sitting code belongs to. */
  party?: Party;
};

/**
 * The customer area's API (ADR 0028), under `/guest/api/`: a guest's phone with a table's or a
 * sitting's code reads the menu, sends order requests and follows them. It shares no cookies or
 * tokens with the back office or devices, and sees nothing but the menu and its own party.
 */
export function registerGuestRoutes(app: FastifyInstance, guest: Guest): void {
  const { limits } = guest;

  /** The shop and table behind the request's code, or an answer already sent. */
  const resolve = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<Access | undefined> => {
    const address = request.ip;
    if (limits.wrongCodes.exhausted(address) || !limits.reads.take(address)) {
      await reply.code(429).send(fail("server.guest.slowDown"));
      return undefined;
    }
    // Every way a code can be wrong gets the same answer, so codes can't be probed.
    const notFound = async () => {
      limits.wrongCodes.take(address);
      await reply.code(404).send(fail("server.guest.notFound"));
      return undefined;
    };
    const code = request.headers[GUEST_CODE_HEADER];
    const access = typeof code === "string" ? guest.tokens.find(code) : undefined;
    const tenant = access && (await guest.tenants.get(access.tenantId));
    if (!access || !tenant) return notFound();
    const settings = await loadGuestSettings(tenant.db, scopeOf(tenant));
    if (access.kind !== settings.codes) return notFound();
    if (!settings.enabled || !guestBaseUrl(guest.config.publicUrls)) {
      await reply.code(403).send(fail("server.guest.off"));
      return undefined;
    }
    const { tables } = await loadFloor(tenant.db, scopeOf(tenant));
    if (access.kind === "table") {
      const table = tables.find((candidate) => candidate.id === access.subjectId);
      return table ? { tenant, kind: "table", table, settings } : notFound();
    }
    const party = await sittingParty(guest, tenant, access.subjectId);
    const table = party && tables.find((candidate) => candidate.id === party.tableId);
    return party && table ? { tenant, kind: "sitting", table, settings, party } : notFound();
  };

  const stateOf = async ({ tenant, kind, table, settings }: Access): Promise<GuestState> => {
    if (settings.paused) return "paused";
    if (kind === "table" && settings.openTablesOnly) {
      if ((await tableOrders(tenant, table)).length === 0) return "seatFirst";
    }
    return "open";
  };

  const partyOf = (access: Access) =>
    access.party
      ? Promise.resolve(access.party)
      : currentParty(guest, access.tenant, access.table.id);

  app.get("/guest/api/menu", async (request, reply): Promise<GuestMenu | FastifyReply> => {
    const access = await resolve(request, reply);
    if (!access) return reply;
    const { tenant, table, settings } = access;
    const [outlet, catalog] = await Promise.all([
      getOutlet(tenant.db, tenant.outletId),
      loadCatalog(tenant.db, scopeOf(tenant)),
    ]);
    if (!outlet) return reply.code(404).send(fail("server.guest.notFound"));
    const dineIn = orderOpenedPayload(outlet, { channel: "dine_in" });
    return {
      shopName: outlet.name,
      tableName: table.name,
      language: outlet.receiptLanguage,
      currency: guest.pack.currency,
      pricing: dineIn.pricing,
      serviceChargeBasisPoints: dineIn.serviceChargeBasisPoints,
      state: await stateOf(access),
      showBill: settings.showBill,
      limits: GUEST_LIMITS,
      ...guestMenuItems(catalog),
    };
  });

  app.get("/guest/api/table", async (request, reply): Promise<GuestTable | FastifyReply> => {
    const access = await resolve(request, reply);
    if (!access) return reply;
    const { tenant, settings } = access;
    await expireRequests(guest, tenant);
    const party = await partyOf(access);
    const requests = party ? await partyRequests(tenant.db, scopeOf(tenant), [party.id]) : [];
    let bill: GuestTable["bill"] = null;
    if (settings.showBill && party) {
      const orders = await Promise.all(party.orderIds.map((id) => loadOrder(tenant, id)));
      bill = billView(orders.filter((order) => order !== undefined));
    }
    return { state: await stateOf(access), requests: requests.map(requestView), bill };
  });

  app.post("/guest/api/requests", { bodyLimit: GUEST_LIMITS.bodyBytes }, async (request, reply) => {
    const access = await resolve(request, reply);
    if (!access) return reply;
    const body = parseBody(guestOrderRequestSchema, request.body, reply);
    if (!body) return reply;
    const { tenant, table, settings } = access;
    if (
      !limits.sendsByAddress.take(request.ip) ||
      !limits.sendsByTable.take(`${tenant.id}\n${table.id}`)
    ) {
      return reply.code(429).send(fail("server.guest.slowDown"));
    }
    return guest.serially(tenant.id, async () => {
      const state = await stateOf(access);
      if (state !== "open") {
        return reply
          .code(409)
          .send(fail(state === "paused" ? "server.guest.paused" : "server.guest.seatFirst"));
      }
      await expireRequests(guest, tenant);
      const priced = priceRequest(await loadCatalog(tenant.db, scopeOf(tenant)), body);
      if ("problem" in priced) return reply.code(409).send(fail(priced.problem));
      const waiting = (await guestRequestsIn(tenant.db, scopeOf(tenant), ["waiting"])).filter(
        (candidate) => candidate.tableId === table.id,
      );
      if (waiting.length >= GUEST_LIMITS.waitingPerTable) {
        return reply.code(429).send(fail("server.guest.tooManyWaiting"));
      }
      const party = (await partyOf(access)) ?? (await seatFromQr(guest, tenant, table));
      const at = guest.now().toISOString();
      const added = await addGuestRequest(tenant.db, scopeOf(tenant), {
        partyId: party.id,
        tableId: table.id,
        lines: priced.lines,
        total: priced.total,
        at,
      });
      await updateParty(tenant.db, party.id, { lastActivityAt: at });
      guest.live.broadcast(tenant.id, { type: "guest" });
      // Straight to the kitchen only for guests staff seated: a photographed QR at an empty
      // table still waits for staff (ADR 0028).
      const seated = party.source === "staff" || (await tableOrders(tenant, table)).length > 0;
      if (settings.autoAccept && seated) {
        const accepted = await acceptRequest(guest, tenant, added.id, GUEST_DEVICE_ID, true);
        if (typeof accepted !== "string") return requestView(accepted.request);
      }
      return requestView(added);
    });
  });

  app.post<{ Params: { id: string } }>("/guest/api/requests/:id/cancel", async (request, reply) => {
    const access = await resolve(request, reply);
    if (!access) return reply;
    const { tenant } = access;
    return guest.serially(tenant.id, async () => {
      const party = await partyOf(access);
      const found = await getGuestRequest(tenant.db, request.params.id);
      if (!found || !party || found.partyId !== party.id) {
        return reply.code(404).send(fail("server.guest.requestNotFound"));
      }
      if (found.status !== "waiting") {
        return reply.code(409).send(fail("server.guest.alreadyDecided"));
      }
      await updateGuestRequest(tenant.db, found.id, {
        status: "cancelled",
        decidedAt: guest.now().toISOString(),
      });
      guest.live.broadcast(tenant.id, { type: "guest" });
      return requestView({ ...found, status: "cancelled" });
    });
  });
}
