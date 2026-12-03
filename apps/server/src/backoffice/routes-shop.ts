import { REGISTER_MODES, SALES_CHANNELS, scaleRulesProblem } from "@openkedai/core";
import {
  createStaff,
  getOutlet,
  isValidPin,
  listStaff,
  type StaffMember,
  type StaffRole,
  updateOutlet,
  updateStaff,
} from "@openkedai/db";
import { LOCALES, type ServerKey } from "@openkedai/i18n";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { bumpRevision } from "../hub";
import { fail } from "../messages";
import { MIN_PASSWORD_LENGTH } from "./accounts";
import type { Office } from "./context";
import { scopeOf } from "./routes-session";
import { requireSignedIn, type SignedIn } from "./session";

const channel = z.enum(SALES_CHANNELS);
const pricing = z.enum(["exclusive", "inclusive"]);
const text = (max: number) => z.string().trim().max(max);

const outletSchema = z.strictObject({
  name: text(100).min(1).optional(),
  code: z
    .string()
    .regex(/^[A-Z0-9]{1,6}$/, "1 to 6 capital letters or digits")
    .optional(),
  address: text(500).optional(),
  phone: text(50).optional(),
  taxRegistrationNumber: text(50).min(1).nullable().optional(),
  pricing: pricing.optional(),
  channelPricing: z.partialRecord(channel, pricing).optional(),
  serviceChargeBasisPoints: z.number().int().min(0).max(10_000).optional(),
  serviceChargeBase: z.enum(["before_tax", "after_tax"]).optional(),
  serviceChargeChannels: z.array(channel).max(SALES_CHANNELS.length).optional(),
  cashRoundingIncrement: z.number().int().min(1).max(100).nullable().optional(),
  receiptHeader: text(1000).optional(),
  receiptFooter: text(1000).optional(),
  receiptLanguage: z.enum(LOCALES).optional(),
  receiptSecondLanguage: z.enum(LOCALES).nullable().optional(),
  kitchenLanguage: z.enum(LOCALES).nullable().optional(),
  shiftBlindClose: z.boolean().optional(),
  duitNowQr: z
    .string()
    .max(700_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,/, "A PNG, JPEG or WebP image")
    .nullable()
    .optional(),
  // ADR 0038: the register devices show, and who may enter a price at the till.
  registerMode: z.enum(REGISTER_MODES).optional(),
  openPriceRole: z.enum(["owner", "manager", "cashier"]).optional(),
  // ADR 0040: the notice when an item out of stock is sold, and who may manage stock.
  warnOutOfStock: z.boolean().optional(),
  stockRole: z.enum(["owner", "manager", "cashier"]).optional(),
  // ADR 0039: how labels printed by the shop's scales are read; checked by core below.
  scaleBarcodes: z
    .array(
      z.strictObject({
        prefix: z.string().max(2),
        embedded: z.enum(["price", "weight"]),
        layout: z.string().max(13),
        decimals: z.number().int().min(0).max(3),
      }),
    )
    .max(10)
    .optional(),
});

const role = z.enum(["owner", "manager", "cashier"]);
const pin = z.string().refine(isValidPin, "A PIN is 4 to 8 digits");
const staffSchema = z.strictObject({ name: text(100).min(1), role, pin });
const staffChangeSchema = z.strictObject({
  name: text(100).min(1).optional(),
  role: role.optional(),
  pin: pin.optional(),
  archived: z.boolean().optional(),
});
const accessSchema = z.strictObject({
  email: z.email().max(200),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
});

/** Outlet settings, staff and PINs, and who may sign in to the back office (M7). */
export function registerShopRoutes(app: FastifyInstance, office: Office): void {
  const { accounts, pack } = office;

  app.get("/api/admin/outlet", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const outlet = await getOutlet(who.tenant.db, who.tenant.outletId);
    return {
      outlet,
      defaults: { cashRoundingIncrement: pack.cashRounding.increment, currency: pack.currency },
    };
  });

  app.patch("/api/admin/outlet", async (request, reply) => {
    const body = parseBody(outletSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const problem = body.scaleBarcodes && scaleRulesProblem(body.scaleBarcodes);
    if (problem) {
      return reply.code(400).send({ ...fail("server.shop.scaleRules", { problem }), problem });
    }
    // Otherwise a manager could hand stock back to managers after an owner kept it to owners.
    if (body.stockRole !== undefined && who.staff.role !== "owner") {
      const current = await getOutlet(who.tenant.db, who.tenant.outletId);
      if (body.stockRole !== (current?.stockRole ?? "manager")) {
        return reply.code(403).send(fail("server.session.ownerOnly"));
      }
    }
    const changes = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined),
    );
    const outlet = await updateOutlet(who.tenant.db, who.tenant.outletId, changes);
    await bumpRevision(who.tenant, office.live);
    return { outlet };
  });

  const staffView = async (who: SignedIn) => {
    const emails = accounts.emailsIn(who.tenant.id);
    const staff = await listStaff(who.tenant.db, scopeOf(who.tenant));
    return {
      staff: staff.map((member) => ({ ...member, email: emails.get(member.id) ?? null })),
      me: who.staff.id,
    };
  };

  app.get("/api/admin/staff", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return staffView(who);
  });

  app.post("/api/admin/staff", async (request, reply) => {
    const body = parseBody(staffSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office, { owner: body.role === "owner" });
    if (!who) return reply;
    try {
      await createStaff(who.tenant.db, scopeOf(who.tenant), body);
    } catch (error) {
      return reply.code(409).send({ error: (error as Error).message });
    }
    await bumpRevision(who.tenant, office.live);
    return staffView(who);
  });

  app.patch<{ Params: { id: string } }>("/api/admin/staff/:id", async (request, reply) => {
    const body = parseBody(staffChangeSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const staff = await listStaff(who.tenant.db, scopeOf(who.tenant));
    const target = staff.find((member) => member.id === request.params.id);
    if (!target) return reply.code(404).send(fail("server.staff.notFound"));
    const problem = staffChangeProblem(who, target, staff, body);
    if (problem) return reply.code(problem.status).send(fail(problem.error));
    try {
      const changes = Object.fromEntries(
        Object.entries(body).filter(([, value]) => value !== undefined),
      );
      await updateStaff(who.tenant.db, scopeOf(who.tenant), target.id, changes);
    } catch (error) {
      return reply.code(409).send({ error: (error as Error).message });
    }
    // Leaving, or no longer an owner or manager: no more back office.
    if (body.archived || body.role === "cashier") {
      accounts.unlink({ tenantId: who.tenant.id, staffId: target.id });
    }
    await bumpRevision(who.tenant, office.live);
    return staffView(who);
  });

  app.put<{ Params: { id: string } }>("/api/admin/staff/:id/access", async (request, reply) => {
    const body = parseBody(accessSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office, { owner: true });
    if (!who) return reply;
    const staff = await listStaff(who.tenant.db, scopeOf(who.tenant));
    const target = staff.find((member) => member.id === request.params.id);
    if (!target || target.role === "cashier") {
      return reply.code(400).send(fail("server.staff.officeRoles"));
    }
    const membership = { tenantId: who.tenant.id, staffId: target.id };
    const holder = accounts.forStaff(membership);
    const existing = accounts.findByEmail(body.email);
    if (existing && existing.id !== holder?.id) {
      return reply.code(409).send({
        error:
          "That email already has an account. Its owner can get a sign-in code from a POS device instead.",
      });
    }
    if (holder && holder.email.toLowerCase() === body.email.toLowerCase()) {
      await accounts.setPassword(holder.id, body.password);
    } else {
      accounts.unlink(membership);
      const account = await accounts.create(body.email, body.password, office.now());
      accounts.link(account.id, membership);
    }
    return staffView(who);
  });

  app.delete<{ Params: { id: string } }>("/api/admin/staff/:id/access", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office, { owner: true });
    if (!who) return reply;
    if (request.params.id === who.staff.id) {
      return reply.code(400).send(fail("server.staff.ownSignIn"));
    }
    accounts.unlink({ tenantId: who.tenant.id, staffId: request.params.id });
    return staffView(who);
  });
}

/**
 * Who may change whom: only owners touch owners or make someone an owner, a
 * shop always keeps an owner, and nobody demotes or removes themselves.
 */
function staffChangeProblem(
  who: SignedIn,
  target: StaffMember,
  staff: readonly StaffMember[],
  body: { role?: StaffRole; archived?: boolean },
): { status: number; error: ServerKey } | undefined {
  const isOwner = who.staff.role === "owner";
  if (!isOwner && (target.role === "owner" || body.role === "owner")) {
    return { status: 403, error: "server.staff.ownerChange" };
  }
  const demoted = body.archived || (body.role !== undefined && body.role !== target.role);
  if (target.id === who.staff.id && demoted) {
    return { status: 400, error: "server.staff.self" };
  }
  const owners = staff.filter((member) => member.role === "owner");
  if (target.role === "owner" && demoted && owners.length === 1) {
    return { status: 400, error: "server.staff.lastOwner" };
  }
  return undefined;
}
