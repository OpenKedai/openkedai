import { malaysia } from "@openkedai/country-my";
import { createDevice, getOutlet, schema } from "@openkedai/db";
import {
  type DisplayCredentials,
  type DisplayFeed,
  type DisplayPairingCode,
  displayPairingLink,
  displayPairRequestSchema,
  displayStatePushSchema,
  formatPairingCode,
} from "@openkedai/sync";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "../config";
import { GUEST_DEVICE_ID } from "../guest/context";
import { AttemptLimiter, parseBody, tooManyTries } from "../http-kit";
import { fail } from "../messages";
import type { Tenant, TenantSpace } from "../tenants";
import { requireDevice } from "./auth";
import {
  createDisplayPairingCode,
  type DisplayIdentity,
  displayAccess,
  displayWasRemoved,
  findDisplay,
  issueDisplayToken,
  useDisplayPairingCode,
} from "./display-tokens";
import type { LiveHub } from "./live";
import { lanAddresses } from "./mdns";
import type { HubRegistry } from "./registry";
import { bumpRevision } from "./shops";

/** A till's state is shown this long after it arrived while the till has no live connection. */
export const DISPLAY_STALE_MS = 60_000;
/** A display state is a few kilobytes; 300 long lines stay well under this. */
const STATE_BODY_LIMIT = 64 * 1024;

export type DisplayOptions = {
  config: Pick<Config, "publicUrls" | "port" | "sourceUrl">;
  registry: HubRegistry;
  tenants: TenantSpace;
  live: LiveHub;
  now?: () => Date;
};

function bearerToken(request: FastifyRequest): string {
  const header = request.headers.authorization;
  return typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";
}

/**
 * Answers 401 and returns undefined unless the request carries a working display token. A
 * device's token is told it isn't a display's; a removed display is told it was removed.
 */
export async function requireDisplay(
  request: FastifyRequest,
  reply: FastifyReply,
  registry: HubRegistry,
  now: Date,
): Promise<DisplayIdentity | undefined> {
  const token = bearerToken(request);
  const display = findDisplay(registry.sqlite, token, now);
  if (display) return display;
  const key =
    token && registry.findDevice(token, now)
      ? "server.display.notADisplay"
      : displayWasRemoved(registry.sqlite, token)
        ? "server.device.removed"
        : "server.device.notPaired";
  await reply.code(401).send(fail(key));
  return undefined;
}

/**
 * Whether `registerId` is a till of the shop a display may follow: a device row that is no
 * display, not the hub's QR device, and not removed.
 */
export async function isTill(
  tenant: Tenant,
  registerId: string,
  registry: HubRegistry,
): Promise<boolean> {
  if (registerId === GUEST_DEVICE_ID) return false;
  const rows = await tenant.db.select({ id: schema.devices.id }).from(schema.devices);
  if (!rows.some((row) => row.id === registerId)) return false;
  if (displayAccess(registry.sqlite, tenant.id).some((row) => row.deviceId === registerId)) {
    return false;
  }
  const access = registry.deviceAccess(tenant.id).find((row) => row.deviceId === registerId);
  return !access?.removedAt;
}

/** A display pairing code for a till, with the page's link at the first address. */
export function displayPairingCode(
  registry: HubRegistry,
  tenantId: string,
  registerId: string,
  addresses: string[],
  now: Date,
): DisplayPairingCode {
  const { code, expiresAt } = createDisplayPairingCode(registry.sqlite, tenantId, registerId, now);
  return {
    code: formatPairingCode(code),
    expiresAt,
    addresses,
    link: displayPairingLink(code, addresses),
  };
}

/** What a display shows now: its till's state if the till is connected or sent it lately. */
export async function displayFeed(
  tenant: Tenant,
  display: DisplayIdentity,
  options: Pick<DisplayOptions, "live" | "config">,
  now: Date,
): Promise<DisplayFeed> {
  const outlet = await getOutlet(tenant.db, tenant.outletId);
  const kept = options.live.displays.get(tenant.id, display.registerId);
  const fresh =
    kept !== undefined &&
    (options.live.isConnected(tenant.id, display.registerId) ||
      now.getTime() - kept.receivedAt < DISPLAY_STALE_MS);
  const { symbol, minorUnits } = malaysia.currency;
  return {
    shopName: outlet?.name ?? "",
    language: outlet?.receiptLanguage ?? "en",
    secondLanguage: outlet?.receiptSecondLanguage ?? null,
    currency: { symbol, minorUnits },
    staticQr: Boolean(outlet?.duitNowQr),
    qrVersion: outlet?.version ?? 0,
    state: fresh ? kept.state : null,
    ...(options.config.sourceUrl && { sourceUrl: options.config.sourceUrl }),
    now: now.toISOString(),
  };
}

/**
 * The customer display's routes (ADR 0041): a till makes pairing codes and sends its state; a
 * display pairs, reads its feed and the shop's static QR. Display tokens work here and on the
 * live WebSocket only. States are kept in memory (`LiveHub.displays`), never stored.
 */
export function registerDisplayRoutes(app: FastifyInstance, options: DisplayOptions): void {
  const { registry, tenants, live, config } = options;
  const now = options.now ?? (() => new Date());
  const attempts = new AttemptLimiter(10, 10 * 60_000);
  const addresses = () =>
    config.publicUrls.length > 0 ? config.publicUrls : lanAddresses(config.port);

  app.post("/api/display/pairing", async (request, reply) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return reply;
    const tenant = await tenants.get(device.tenantId);
    if (!tenant || !(await isTill(tenant, device.deviceId, registry))) {
      return reply.code(404).send(fail("server.display.noSuchRegister"));
    }
    return displayPairingCode(registry, tenant.id, device.deviceId, addresses(), now());
  });

  app.post("/api/display/pair", async (request, reply) => {
    const pair = parseBody(displayPairRequestSchema, request.body, reply);
    if (!pair) return reply;
    if (!attempts.allow(request.ip)) return tooManyTries(reply);
    const used = useDisplayPairingCode(registry.sqlite, pair.code, now());
    if (!used) {
      attempts.fail(request.ip);
      return reply.code(401).send(fail("server.pairingCode.wrong"));
    }
    const tenant = await tenants.get(used.tenantId);
    if (!tenant) return reply.code(404).send(fail("server.device.shopNotHere"));
    if (!(await isTill(tenant, used.registerId, registry))) {
      return reply.code(404).send(fail("server.display.noSuchRegister"));
    }
    const rows = await tenant.db.select({ code: schema.devices.code }).from(schema.devices);
    const next =
      Math.max(0, ...rows.map(({ code }) => Number(/^D(\d+)$/.exec(code)?.[1] ?? 0))) + 1;
    const device = await createDevice(tenant.db, {
      tenantId: tenant.id,
      outletId: tenant.outletId,
      code: `D${next}`,
      name: pair.name,
    });
    const identity = { tenantId: tenant.id, deviceId: device.id, registerId: used.registerId };
    const displayToken = issueDisplayToken(registry.sqlite, identity, now());
    await bumpRevision(tenant, live);
    live.notifyDevice(tenant.id, used.registerId, { type: "display" });
    request.log.info({ tenant: tenant.id, device: device.id }, "Customer display paired");
    return { ...identity, outletId: tenant.outletId, displayToken } satisfies DisplayCredentials;
  });

  app.post("/api/display/state", { bodyLimit: STATE_BODY_LIMIT }, async (request, reply) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return reply;
    // The parsed value, so fields the schema doesn't name are dropped before anything keeps them.
    const push = parseBody(displayStatePushSchema, request.body, reply);
    if (!push) return reply;
    const { tenantId, deviceId } = device;
    if (live.displays.put(tenantId, deviceId, push.state, now().getTime())) {
      live.notifyDisplays(tenantId, deviceId);
    }
    return { watching: live.watching(tenantId, deviceId) };
  });

  app.get("/api/display", async (request, reply) => {
    const display = await requireDisplay(request, reply, registry, now());
    if (!display) return reply;
    const tenant = await tenants.get(display.tenantId);
    if (!tenant) return reply.code(404).send(fail("server.device.shopNotHere"));
    return displayFeed(tenant, display, options, now());
  });

  app.get("/api/display/qr", async (request, reply) => {
    const display = await requireDisplay(request, reply, registry, now());
    if (!display) return reply;
    const tenant = await tenants.get(display.tenantId);
    if (!tenant) return reply.code(404).send(fail("server.device.shopNotHere"));
    const outlet = await getOutlet(tenant.db, tenant.outletId);
    return { image: outlet?.duitNowQr ?? null };
  });
}
