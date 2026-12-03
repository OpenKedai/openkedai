import { isExtensionEvent } from "@openkedai/core";
import {
  applyCatalogRows,
  type CatalogRows,
  createDevice,
  exportCatalogRows,
  schema,
} from "@openkedai/db";
import { readEvent } from "@openkedai/events";
import {
  type Credentials,
  catalogPushSchema,
  claimRequestSchema,
  formatPairingCode,
  HUB_API_VERSION,
  HUB_FEATURES,
  HUB_MIN_API_VERSION,
  type HubInfo,
  hubProof,
  MAX_BATCH,
  type ProveResult,
  pairRequestSchema,
  proveRequestSchema,
  pushRequestSchema,
  rejoinRequestSchema,
} from "@openkedai/sync";
import { eq, max } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { Config } from "../config";
import { AttemptLimiter, parseBody as parse, tooManyTries } from "../http-kit";
import { fail } from "../messages";
import type { PluginKernel } from "../plugins";
import { catchUpStockLater, type Tenant, type TenantSpace } from "../tenants";
import { requireDevice } from "./auth";
import type { LiveHub } from "./live";
import { lanAddresses } from "./mdns";
import type { HubRegistry } from "./registry";
import { bumpRevision as bump, catalogRevision, logId } from "./shops";

export type HubRouteOptions = {
  config: Pick<Config, "hubName" | "setupCode" | "publicUrls" | "port" | "sourceUrl">;
  registry: HubRegistry;
  tenants: TenantSpace;
  kernel: PluginKernel;
  live: LiveHub;
  serverVersion: string;
  now?: () => Date;
};

/** Big enough for a whole catalog with a DuitNow QR image, after inflating. */
const LARGE_BODY = 8 * 1024 * 1024;

/** The hub API (ADR 0019). */
export function registerHubRoutes(app: FastifyInstance, options: HubRouteOptions): void {
  const { config, registry, tenants, kernel, live } = options;
  const now = options.now ?? (() => new Date());
  const attempts = new AttemptLimiter(10, 10 * 60_000);

  const tenantOf = async (tenantId: string, reply: FastifyReply) => {
    const tenant = await tenants.get(tenantId);
    if (!tenant) await reply.code(404).send(fail("server.device.shopNotHere"));
    return tenant;
  };

  const bumpRevision = (tenant: Tenant) => bump(tenant, live);

  const credentials = (tenant: Tenant, deviceId: string, deviceCode: string): Credentials => ({
    tenantId: tenant.id,
    outletId: tenant.outletId,
    deviceId,
    deviceCode,
    deviceToken: registry.issueToken({ tenantId: tenant.id, deviceId }, now()),
    hubName: config.hubName,
    hubId: registry.hubId(),
  });

  app.get(
    "/api/hub",
    async (): Promise<HubInfo> => ({
      apiVersion: HUB_API_VERSION,
      minApiVersion: HUB_MIN_API_VERSION,
      features: [...HUB_FEATURES],
      serverVersion: options.serverVersion,
      name: config.hubName,
      claimed: registry.isClaimed(),
      hubId: registry.hubId(),
      sourceUrl: config.sourceUrl,
    }),
  );

  // A device that found a hub on the network checks it is its own before sending its token (M8.5).
  app.post("/api/hub/prove", async (request, reply): Promise<ProveResult | typeof reply> => {
    const prove = parse(proveRequestSchema, request.body, reply);
    if (!prove) return reply;
    return {
      hubId: registry.hubId(),
      proofs: registry.activeTokenHashes(prove.deviceId).map((hash) => hubProof(hash, prove.nonce)),
    };
  });

  app.post("/api/hub/claim", { bodyLimit: LARGE_BODY }, async (request, reply) => {
    const claim = parse(claimRequestSchema, request.body, reply);
    if (!claim) return reply;
    if (registry.tenantIds().includes(claim.tenantId)) {
      return reply.code(409).send(fail("server.shop.exists"));
    }
    if (!attempts.allow(request.ip)) {
      return tooManyTries(reply);
    }
    if (!registry.checkSetupCode(claim.setupCode, config.setupCode)) {
      attempts.fail(request.ip);
      return reply.code(401).send(fail("server.setupCode.wrong"));
    }
    const problem = scopeProblem(claim.catalog, claim.tenantId);
    if (problem) return reply.code(400).send({ error: problem });
    if (!claim.catalog.outlets.some((outlet) => outlet.id === claim.outletId)) {
      return reply.code(400).send(fail("server.shop.noOutlet"));
    }

    const tenant = await tenants.create(claim.tenantId);
    const devices = claim.catalog.devices.some((device) => device.id === claim.device.id)
      ? claim.catalog.devices
      : [
          ...claim.catalog.devices,
          {
            ...claim.device,
            tenantId: claim.tenantId,
            outletId: claim.outletId,
            createdAt: now().toISOString(),
          },
        ];
    await applyCatalogRows(tenant.db, { ...claim.catalog, devices }, "hub");
    registry.addTenant(claim.tenantId, claim.outletId, now());
    tenant.outletId = claim.outletId;
    await bumpRevision(tenant);
    await kernel.refreshTenants();
    app.log.info({ tenant: tenant.id }, "Shop added to the hub");
    return credentials(tenant, claim.device.id, claim.device.code);
  });

  app.post("/api/pairing", async (request, reply) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return reply;
    const { code, expiresAt } = registry.createPairingCode(device.tenantId, now());
    const addresses = config.publicUrls.length > 0 ? config.publicUrls : lanAddresses(config.port);
    return { code: formatPairingCode(code), expiresAt, addresses };
  });

  app.post("/api/devices/pair", async (request, reply) => {
    const pair = parse(pairRequestSchema, request.body, reply);
    if (!pair) return reply;
    if (!attempts.allow(request.ip)) {
      return tooManyTries(reply);
    }
    const tenantId = registry.usePairingCode(pair.code, now());
    if (!tenantId) {
      attempts.fail(request.ip);
      return reply.code(401).send(fail("server.pairingCode.wrong"));
    }
    const tenant = await tenantOf(tenantId, reply);
    if (!tenant) return reply;
    const existing = await tenant.db.select({ code: schema.devices.code }).from(schema.devices);
    const next =
      Math.max(0, ...existing.map(({ code }) => Number(/^T(\d+)$/.exec(code)?.[1] ?? 0))) + 1;
    const device = await createDevice(tenant.db, {
      tenantId: tenant.id,
      outletId: tenant.outletId,
      code: `T${next}`,
      name: pair.deviceName,
    });
    await bumpRevision(tenant);
    app.log.info({ tenant: tenant.id, device: device.id }, "Device paired");
    return credentials(tenant, device.id, device.code);
  });

  app.post("/api/devices/rejoin", async (request, reply) => {
    const rejoin = parse(rejoinRequestSchema, request.body, reply);
    if (!rejoin) return reply;
    if (!attempts.allow(request.ip)) return tooManyTries(reply);
    const tenantId = registry.usePairingCode(rejoin.code, now());
    if (!tenantId) {
      attempts.fail(request.ip);
      return reply.code(401).send(fail("server.pairingCode.wrong"));
    }
    const tenant = await tenantOf(tenantId, reply);
    if (!tenant) return reply;
    const [device] = await tenant.db
      .select()
      .from(schema.devices)
      .where(eq(schema.devices.id, rejoin.deviceId));
    if (!device) {
      return reply.code(404).send(fail("server.device.neverInShop"));
    }
    app.log.info({ tenant: tenant.id, device: device.id }, "Device paired again");
    return credentials(tenant, device.id, device.code);
  });

  app.post("/api/events", { bodyLimit: LARGE_BODY }, async (request, reply) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return reply;
    const push = parse(pushRequestSchema, request.body, reply);
    if (!push) return reply;
    const tenant = await tenantOf(device.tenantId, reply);
    if (!tenant) return reply;

    const receivedAt = now().toISOString();
    const valid = [];
    const rejected: { id: string; reason: string }[] = [];
    for (const raw of push.events) {
      const id = String((raw as { id?: unknown })?.id ?? "");
      try {
        // A device may run another release: keep what this hub doesn't know (ADR 0030).
        const event = readEvent(raw);
        if (isExtensionEvent(event)) throw new Error("Devices can't write plugin events");
        if (event.tenantId !== device.tenantId)
          throw new Error("The event belongs to another shop");
        if (event.deviceId !== device.deviceId)
          throw new Error("The event was written by another device");
        valid.push({ ...event, receivedAt });
      } catch (error) {
        rejected.push({ id, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    const stored = await tenant.events.append(valid);
    const cursor = await lastCursor(tenant);
    if (stored.inserted.length > 0) {
      kernel.notify(tenant.id);
      live.broadcast(tenant.id, { type: "events", cursor });
      catchUpStockLater(tenant, app.log);
    }
    if (rejected.length > 0) app.log.warn({ device: device.deviceId, rejected }, "Events rejected");
    return {
      inserted: stored.inserted.length,
      duplicates: stored.duplicates.length,
      rejected,
      cursor,
    };
  });

  app.get<{ Querystring: { after?: string; limit?: string } }>(
    "/api/events",
    async (request, reply) => {
      const device = await requireDevice(request, reply, registry);
      if (!device) return reply;
      const tenant = await tenantOf(device.tenantId, reply);
      if (!tenant) return reply;
      const after = Math.max(0, Number.parseInt(request.query.after ?? "0", 10) || 0);
      const limit = Math.min(
        MAX_BATCH,
        Math.max(1, Number.parseInt(request.query.limit ?? "", 10) || MAX_BATCH),
      );
      const page = await tenant.events.since(after, limit);
      // A device that has seen further than this log ends: the hub was restored from a backup.
      // Say where the log ends, so the device sends its events again (ADR 0023).
      const cursor =
        page.events.length === 0 ? Math.min(after, await lastCursor(tenant)) : page.cursor;
      return {
        events: page.events,
        cursor,
        more: page.events.length === limit,
        logId: await logId(tenant),
      };
    },
  );

  app.get("/api/catalog", async (request, reply) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return reply;
    const tenant = await tenantOf(device.tenantId, reply);
    if (!tenant) return reply;
    const revision = await catalogRevision(tenant);
    return { revision, rows: await exportCatalogRows(tenant.db, tenant.id) };
  });

  app.post("/api/catalog", { bodyLimit: LARGE_BODY }, async (request, reply) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return reply;
    const push = parse(catalogPushSchema, request.body, reply);
    if (!push) return reply;
    const tenant = await tenantOf(device.tenantId, reply);
    if (!tenant) return reply;
    const problem = scopeProblem(push.rows, tenant.id);
    if (problem) return reply.code(400).send({ error: problem });
    // Devices are registered by the hub; a device can't add or rename one through a push.
    const result = await applyCatalogRows(tenant.db, { ...push.rows, devices: [] }, "hub");
    const revision =
      result.applied > 0 ? await bumpRevision(tenant) : await catalogRevision(tenant);
    return { revision, applied: result.applied, stale: result.stale };
  });
}

/** Every row must belong to the shop it is sent to. */
function scopeProblem(rows: CatalogRows, tenantId: string): string | undefined {
  const all = [
    ...rows.organizations,
    ...rows.outlets,
    ...rows.categories,
    ...rows.modifierGroups,
    ...rows.products,
    ...rows.barcodes,
    ...rows.modifiers,
    ...rows.staff,
    ...rows.areas,
    ...rows.tables,
    ...rows.stations,
    ...rows.tenders,
    ...rows.devices,
  ];
  return all.some((row) => row.tenantId !== tenantId) ? "A row belongs to another shop" : undefined;
}

/** Where the shop's log ends: the cursor live notices carry. */
export async function lastCursor(tenant: Tenant): Promise<number> {
  const [row] = await tenant.db.select({ last: max(schema.events.seq) }).from(schema.events);
  return row?.last ?? 0;
}
