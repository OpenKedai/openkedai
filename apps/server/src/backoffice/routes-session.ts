import {
  createOutlet,
  createStaff,
  getOutlet,
  isValidPin,
  newId,
  seedSampleMenu,
} from "@openkedai/db";
import { formatPairingCode, signInCodeRequestSchema } from "@openkedai/sync";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { parseBody, tooManyTries } from "../http-kit";
import { bumpRevision, lanAddresses, requireDevice } from "../hub";
import { fail } from "../messages";
import type { Tenant } from "../tenants";
import { type Account, MIN_PASSWORD_LENGTH } from "./accounts";
import type { Office } from "./context";
import {
  backOfficeStaff,
  clearSessionCookie,
  requireSignedIn,
  setSessionCookie,
  signedIn,
} from "./session";

const password = z.string().min(MIN_PASSWORD_LENGTH).max(200);
const email = z.email().max(200);
const code = z.string().trim().min(1).max(20);

const signInSchema = z.strictObject({ email: z.string().max(200), password: z.string().max(200) });

export const setupSchema = z.strictObject({
  setupCode: code,
  shop: z.strictObject({
    name: z.string().trim().min(1).max(100),
    address: z.string().trim().max(500).default(""),
    phone: z.string().trim().max(50).default(""),
    taxRegistrationNumber: z.string().trim().min(1).max(50).nullable(),
    pricing: z.enum(["exclusive", "inclusive"]),
    serviceChargeBasisPoints: z.number().int().min(0).max(10_000),
  }),
  owner: z.strictObject({
    name: z.string().trim().min(1).max(100),
    pin: z.string().refine(isValidPin, "A PIN is 4 to 8 digits"),
    // Left out when the person is signed in already: the new shop joins their account.
    email: email.optional(),
    password: password.optional(),
  }),
  sampleMenu: z.boolean(),
});

const redeemSchema = z.strictObject({
  code,
  email: email.optional(),
  password: password.optional(),
});

/** What the browser knows about who is signed in. */
export type SessionView = {
  email: string;
  shop: { id: string; name: string };
  staff: { id: string; name: string; role: "owner" | "manager" };
  shops: { id: string; name: string }[];
  /** How the shop's money is written, from its country pack. */
  currency: { code: string; symbol: string; minorUnits: number };
};

/**
 * Signing in and out, the first-run setup wizard, sign-in codes from POS
 * devices, and changing a password (ADR 0020).
 */
export function registerSessionRoutes(app: FastifyInstance, office: Office): void {
  const { accounts, registry, tenants, attempts } = office;

  /** The shops an account may manage, by name. */
  const shopsOf = async (accountId: string) => {
    const shops = [];
    for (const membership of accounts.shopsOf(accountId)) {
      const tenant = await tenants.get(membership.tenantId);
      if (!tenant || !(await backOfficeStaff(tenant, membership.staffId))) continue;
      shops.push({ tenant, staffId: membership.staffId, name: await shopName(tenant) });
    }
    return shops;
  };

  const view = async (account: Account, tenantId: string): Promise<SessionView> => {
    const shops = await shopsOf(account.id);
    const current = shops.find((shop) => shop.tenant.id === tenantId);
    const staff = current && (await backOfficeStaff(current.tenant, current.staffId));
    if (!current || !staff) throw new Error("The session's shop is gone");
    return {
      email: account.email,
      shop: { id: current.tenant.id, name: current.name },
      staff: { id: staff.id, name: staff.name, role: staff.role },
      shops: shops.map((shop) => ({ id: shop.tenant.id, name: shop.name })),
      currency: office.pack.currency,
    };
  };

  const startSession = async (
    request: FastifyRequest,
    reply: FastifyReply,
    account: Account,
    tenantId: string,
  ) => {
    setSessionCookie(reply, request, accounts.startSession(account.id, tenantId, office.now()));
    return view(account, tenantId);
  };

  /** Too many wrong guesses from this address (or for this email)? */
  const blocked = (request: FastifyRequest, key?: string) =>
    !attempts.allow(request.ip) || (key !== undefined && !attempts.allow(key));
  const failed = (request: FastifyRequest, key?: string) => {
    attempts.fail(request.ip);
    if (key !== undefined) attempts.fail(key);
  };

  app.get("/api/session", async (request, reply) => {
    const who = await signedIn(request, office);
    if (!who) return reply.code(401).send(fail("server.session.notSignedIn"));
    return view({ id: who.session.accountId, email: who.session.email }, who.tenant.id);
  });

  app.post("/api/session", async (request, reply) => {
    const body = parseBody(signInSchema, request.body, reply);
    if (!body) return reply;
    const key = `email:${body.email.trim().toLowerCase()}`;
    if (blocked(request, key)) return tooManyTries(reply);
    const account = await accounts.verify(body.email, body.password);
    if (!account) {
      failed(request, key);
      return reply.code(401).send(fail("server.session.wrongPassword"));
    }
    const [first] = await shopsOf(account.id);
    if (!first) {
      return reply.code(403).send(fail("server.session.noShops"));
    }
    return startSession(request, reply, account, first.tenant.id);
  });

  app.delete("/api/session", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    accounts.endSession(who.token, office.now());
    clearSessionCookie(reply, request);
    return reply.code(204).send();
  });

  app.post("/api/session/shop", async (request, reply) => {
    const body = parseBody(z.strictObject({ shopId: z.string() }), request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const shops = await shopsOf(who.session.accountId);
    if (!shops.some((shop) => shop.tenant.id === body.shopId)) {
      return reply.code(404).send(fail("server.session.notYourShop"));
    }
    accounts.switchShop(who.token, body.shopId);
    return view({ id: who.session.accountId, email: who.session.email }, body.shopId);
  });

  app.post("/api/setup/check", async (request, reply) => {
    const body = parseBody(z.strictObject({ setupCode: code }), request.body, reply);
    if (!body) return reply;
    if (blocked(request)) return tooManyTries(reply);
    if (!registry.checkSetupCode(body.setupCode, office.config.setupCode)) {
      failed(request);
      return reply.code(401).send(fail("server.setupCode.wrong"));
    }
    return reply.code(204).send();
  });

  app.post("/api/setup", async (request, reply) => {
    const body = parseBody(setupSchema, request.body, reply);
    if (!body) return reply;
    if (blocked(request)) return tooManyTries(reply);
    if (!registry.checkSetupCode(body.setupCode, office.config.setupCode)) {
      failed(request);
      return reply.code(401).send(fail("server.setupCode.wrong"));
    }
    const who = await signedIn(request, office);
    let account: Account | undefined = who && {
      id: who.session.accountId,
      email: who.session.email,
    };
    if (!account) {
      if (!body.owner.email || !body.owner.password) {
        return reply.code(400).send(fail("server.session.chooseLogin"));
      }
      if (accounts.findByEmail(body.owner.email)) {
        return reply.code(409).send(fail("server.session.emailTakenAddShop"));
      }
    }

    const tenant = await createShop(office, body);
    const owner = await createStaff(tenant.db, scopeOf(tenant), {
      name: body.owner.name,
      role: "owner",
      pin: body.owner.pin,
    });
    account ??= await accounts.create(
      body.owner.email as string,
      body.owner.password as string,
      office.now(),
    );
    accounts.link(account.id, { tenantId: tenant.id, staffId: owner.id });
    await bumpRevision(tenant, office.live);
    app.log.info({ tenant: tenant.id }, "Shop set up in the back office");
    if (who) {
      accounts.switchShop(who.token, tenant.id);
      return view(account, tenant.id);
    }
    return startSession(request, reply, account, tenant.id);
  });

  app.post("/api/account/redeem", async (request, reply) => {
    const body = parseBody(redeemSchema, request.body, reply);
    if (!body) return reply;
    if (blocked(request)) return tooManyTries(reply);
    const membership = accounts.useSignInCode(body.code, office.now());
    if (!membership) {
      failed(request);
      return reply.code(401).send(fail("server.signInCode.wrong"));
    }
    const tenant = await tenants.get(membership.tenantId);
    const staff = tenant && (await backOfficeStaff(tenant, membership.staffId));
    if (!tenant || !staff) {
      return reply.code(403).send(fail("server.staff.officeRoles"));
    }

    // Signed in already: the shop joins this account.
    const who = await signedIn(request, office);
    if (who) {
      const account = { id: who.session.accountId, email: who.session.email };
      accounts.link(account.id, membership);
      accounts.switchShop(who.token, tenant.id);
      return view(account, tenant.id);
    }
    if (!body.password) return reply.code(400).send(fail("server.session.choosePassword"));
    // The staff member's own account: the code resets its password.
    const existing = accounts.forStaff(membership);
    if (existing) {
      await accounts.setPassword(existing.id, body.password);
      return startSession(request, reply, existing, tenant.id);
    }
    if (!body.email) return reply.code(400).send(fail("server.session.enterEmail"));
    if (accounts.findByEmail(body.email)) {
      return reply.code(409).send(fail("server.session.emailTakenCode"));
    }
    const account = await accounts.create(body.email, body.password, office.now());
    accounts.link(account.id, membership);
    return startSession(request, reply, account, tenant.id);
  });

  app.post("/api/account/password", async (request, reply) => {
    const body = parseBody(
      z.strictObject({ current: z.string().max(200), next: password }),
      request.body,
      reply,
    );
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    if (blocked(request)) return tooManyTries(reply);
    const account = await accounts.verify(who.session.email, body.current);
    if (!account) {
      failed(request);
      return reply.code(401).send(fail("server.session.currentPassword"));
    }
    await accounts.setPassword(account.id, body.next);
    return startSession(request, reply, account, who.tenant.id);
  });

  // A POS device asks for a code on behalf of the owner or manager using it (ADR 0020).
  app.post("/api/sign-in-codes", async (request, reply) => {
    const device = await requireDevice(request, reply, registry);
    if (!device) return reply;
    const body = parseBody(signInCodeRequestSchema, request.body, reply);
    if (!body) return reply;
    const tenant = await tenants.get(device.tenantId);
    if (!tenant || !(await backOfficeStaff(tenant, body.staffId))) {
      return reply.code(403).send(fail("server.staff.officeRoles"));
    }
    const created = accounts.createSignInCode(
      { tenantId: tenant.id, staffId: body.staffId },
      office.now(),
    );
    return {
      code: formatPairingCode(created.code),
      expiresAt: created.expiresAt,
      addresses: webAddresses(office),
    };
  });
}

/** Where the back office can be opened: the public address, or every LAN address. */
export function webAddresses(office: Pick<Office, "config">): string[] {
  const { config } = office;
  return config.publicUrls.length > 0 ? config.publicUrls : lanAddresses(config.port);
}

export const scopeOf = (tenant: Tenant) => ({ tenantId: tenant.id, outletId: tenant.outletId });

export async function shopName(tenant: Tenant): Promise<string> {
  return (await getOutlet(tenant.db, tenant.outletId))?.name ?? tenant.id;
}

/** A new shop with one outlet, the country pack's defaults and the wizard's answers. */
async function createShop(office: Office, body: z.output<typeof setupSchema>): Promise<Tenant> {
  const { pack } = office;
  const tenantId = newId();
  const outletId = newId();
  const tenant = await office.tenants.create(tenantId);
  await createOutlet(tenant.db, {
    id: outletId,
    tenantId,
    code: "K1",
    name: body.shop.name,
    address: body.shop.address,
    phone: body.shop.phone,
    country: pack.country,
    taxRegistrationNumber: body.shop.taxRegistrationNumber,
    pricing: body.shop.pricing,
    serviceChargeBasisPoints: body.shop.serviceChargeBasisPoints,
    serviceChargeBase: pack.serviceCharge.base,
    serviceChargeChannels: pack.serviceCharge.channels,
  });
  tenant.outletId = outletId;
  if (body.sampleMenu) await seedSampleMenu(tenant.db, { tenantId, outletId });
  office.registry.addTenant(tenantId, outletId, office.now());
  await office.kernel.refreshTenants();
  return tenant;
}
