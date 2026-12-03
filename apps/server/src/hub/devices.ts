import { schema, updateDevice } from "@openkedai/db";
import type { DeviceList, DeviceWhoami } from "@openkedai/sync";
import type { FastifyInstance } from "fastify";
import type { Config } from "../config";
import { GUEST_DEVICE_ID } from "../guest/context";
import { fail } from "../messages";
import type { Tenant, TenantSpace } from "../tenants";
import { requireDevice } from "./auth";
import { displayAccess, revokeDisplay } from "./display-tokens";
import type { LiveHub } from "./live";
import type { HubRegistry } from "./registry";
import { bumpRevision } from "./shops";

export type DeviceServices = {
  registry: HubRegistry;
  live: LiveHub;
  now: () => Date;
};

/** A shop's devices with their access: the hub itself, if it has a row, is left out. */
export async function listDevices(
  tenant: Tenant,
  registry: HubRegistry,
): Promise<DeviceList["devices"]> {
  const access = new Map(registry.deviceAccess(tenant.id).map((row) => [row.deviceId, row]));
  // Customer displays (ADR 0041) have display tokens, and the till they follow.
  const displays = new Map(
    displayAccess(registry.sqlite, tenant.id).map((row) => [row.deviceId, row]),
  );
  const rows = await tenant.db.select().from(schema.devices).orderBy(schema.devices.createdAt);
  // The device QR orders are written by on the hub (ADR 0028) has no token and can't be removed.
  return rows
    .filter((device) => device.id !== GUEST_DEVICE_ID)
    .map((device) => {
      const display = displays.get(device.id);
      const row = display ?? access.get(device.id);
      return {
        id: device.id,
        code: device.code,
        name: device.name,
        createdAt: device.createdAt,
        // A device that never paired (a shop's devices from before it moved) has no access to remove.
        removedAt: row?.removedAt ?? null,
        lastSeenAt: row?.lastSeenAt ?? null,
        kind: display ? ("display" as const) : ("device" as const),
        ...(display && { registerId: display.registerId }),
      };
    });
}

/**
 * Removes a device (ADR 0019, 0020): its tokens stop working at once and its
 * live connection is closed with a reason. Its row and sales stay, and it can
 * be paired again with a new code. Returns false for an unknown device.
 */
export async function removeDevice(
  tenant: Tenant,
  deviceId: string,
  services: DeviceServices,
): Promise<boolean> {
  const devices = await listDevices(tenant, services.registry);
  if (!devices.some((device) => device.id === deviceId)) return false;
  services.registry.revokeDevice({ tenantId: tenant.id, deviceId }, services.now());
  revokeDisplay(services.registry.sqlite, tenant.id, deviceId, services.now());
  // Closes its sockets, and forgets its display state if it was a till.
  services.live.disconnect(tenant.id, deviceId);
  return true;
}

export async function renameDevice(
  tenant: Tenant,
  deviceId: string,
  name: string,
  live: LiveHub,
): Promise<boolean> {
  const devices = await tenant.db.select({ id: schema.devices.id }).from(schema.devices);
  if (!devices.some((device) => device.id === deviceId)) return false;
  await updateDevice(tenant.db, deviceId, { name });
  await bumpRevision(tenant, live);
  return true;
}

/**
 * Device routes for the POS app's Settings → Hub: who am I (checked before
 * following the hub to a new address), the shop's devices, and removing one.
 * Staff roles are the app's to enforce (ADR 0019): owners and managers only.
 */
export function registerDeviceRoutes(
  app: FastifyInstance,
  options: DeviceServices & { tenants: TenantSpace; config: Pick<Config, "hubName"> },
): void {
  const { registry, tenants } = options;

  const deviceAndShop = async (
    request: Parameters<typeof requireDevice>[0],
    reply: Parameters<typeof requireDevice>[1],
  ) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return undefined;
    const tenant = await tenants.get(device.tenantId);
    if (!tenant) {
      await reply.code(404).send(fail("server.device.shopNotHere"));
      return undefined;
    }
    return { device, tenant };
  };

  app.get("/api/devices/me", async (request, reply): Promise<DeviceWhoami | typeof reply> => {
    const found = await deviceAndShop(request, reply);
    if (!found) return reply;
    return {
      tenantId: found.tenant.id,
      outletId: found.tenant.outletId,
      deviceId: found.device.deviceId,
      hubName: options.config.hubName,
      hubId: registry.hubId(),
    };
  });

  app.get("/api/devices", async (request, reply) => {
    const found = await deviceAndShop(request, reply);
    if (!found) return reply;
    return { devices: await listDevices(found.tenant, registry) } satisfies DeviceList;
  });

  app.post<{ Params: { id: string } }>("/api/devices/:id/remove", async (request, reply) => {
    const found = await deviceAndShop(request, reply);
    if (!found) return reply;
    if (request.params.id === found.device.deviceId) {
      return reply.code(400).send(fail("server.device.removeSelf"));
    }
    if (!(await removeDevice(found.tenant, request.params.id, options))) {
      return reply.code(404).send(fail("server.device.notFound"));
    }
    request.log.info({ tenant: found.tenant.id, device: request.params.id }, "Device removed");
    return { devices: await listDevices(found.tenant, registry) } satisfies DeviceList;
  });
}
