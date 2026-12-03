import { formatPairingCode, pairingLink } from "@openkedai/sync";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { listDevices, removeDevice, renameDevice } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { webAddresses } from "./routes-session";
import { requireSignedIn } from "./session";

/** The devices page and the pairing page (M7, ADR 0019). */
export function registerDeviceAdminRoutes(app: FastifyInstance, office: Office): void {
  const { registry } = office;

  app.get("/api/admin/devices", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return { devices: await listDevices(who.tenant, registry) };
  });

  app.patch<{ Params: { id: string } }>("/api/admin/devices/:id", async (request, reply) => {
    const body = parseBody(
      z.strictObject({ name: z.string().trim().min(1).max(100) }),
      request.body,
      reply,
    );
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    if (!(await renameDevice(who.tenant, request.params.id, body.name, office.live))) {
      return reply.code(404).send(fail("server.device.notFound"));
    }
    return { devices: await listDevices(who.tenant, registry) };
  });

  app.post<{ Params: { id: string } }>("/api/admin/devices/:id/remove", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    if (!(await removeDevice(who.tenant, request.params.id, office))) {
      return reply.code(404).send(fail("server.device.notFound"));
    }
    request.log.info({ tenant: who.tenant.id, device: request.params.id }, "Device removed");
    return { devices: await listDevices(who.tenant, registry) };
  });

  app.post("/api/admin/pairing", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const { code, expiresAt } = registry.createPairingCode(who.tenant.id, office.now());
    // The address this page was opened at comes first: it is known to reach the hub.
    const host = request.headers.host;
    const here =
      host && !/^(localhost|127\.|\[::1\])/.test(host)
        ? `${request.protocol}://${host}`
        : undefined;
    const addresses = [...new Set([...(here ? [here] : []), ...webAddresses(office)])];
    return {
      code: formatPairingCode(code),
      expiresAt,
      addresses,
      link: pairingLink(code, addresses),
    };
  });
}
