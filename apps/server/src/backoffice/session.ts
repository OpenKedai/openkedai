import { listStaff, type StaffMember } from "@openkedai/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { fail } from "../messages";
import type { Tenant } from "../tenants";
import { SESSION_TTL_MS, type Session } from "./accounts";
import type { Office } from "./context";

export const SESSION_COOKIE = "openkedai_session";

export type BackOfficeRole = "owner" | "manager";

/** A signed-in owner or manager, in the shop their session is on. */
export type SignedIn = {
  token: string;
  session: Session;
  tenant: Tenant;
  staff: StaffMember & { role: BackOfficeRole };
};

/** The staff member an account signs in as in a shop, if they may use the back office. */
export async function backOfficeStaff(
  tenant: Tenant,
  staffId: string,
): Promise<(StaffMember & { role: BackOfficeRole }) | undefined> {
  const staff = await listStaff(tenant.db, { tenantId: tenant.id, outletId: tenant.outletId });
  const member = staff.find((candidate) => candidate.id === staffId);
  return member && member.role !== "cashier"
    ? (member as StaffMember & { role: BackOfficeRole })
    : undefined;
}

export function cookieOf(request: FastifyRequest, name: string): string | undefined {
  for (const part of String(request.headers.cookie ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }
  return undefined;
}

/** The session behind the request's cookie, while its account still manages that shop. */
export async function signedIn(
  request: FastifyRequest,
  office: Pick<Office, "accounts" | "tenants" | "now">,
): Promise<SignedIn | undefined> {
  const token = cookieOf(request, SESSION_COOKIE);
  if (!token) return undefined;
  const session = office.accounts.findSession(token, office.now());
  if (!session) return undefined;
  const membership = office.accounts
    .shopsOf(session.accountId)
    .find((shop) => shop.tenantId === session.tenantId);
  const tenant = membership && (await office.tenants.get(membership.tenantId));
  const staff = tenant && membership && (await backOfficeStaff(tenant, membership.staffId));
  return tenant && staff ? { token, session, tenant, staff } : undefined;
}

/**
 * Answers 401 (not signed in) or 403 (an owner's job) and returns undefined
 * unless the request may go ahead. Changes must carry the `x-openkedai-api`
 * header, which another site's page can't send, so a forged form can't use
 * the cookie.
 */
export async function requireSignedIn(
  request: FastifyRequest,
  reply: FastifyReply,
  office: Pick<Office, "accounts" | "tenants" | "now">,
  { owner = false }: { owner?: boolean } = {},
): Promise<SignedIn | undefined> {
  if (!["GET", "HEAD"].includes(request.method) && !request.headers["x-openkedai-api"]) {
    await reply.code(403).send(fail("server.session.header"));
    return undefined;
  }
  const who = await signedIn(request, office);
  if (!who) {
    await reply.code(401).send(fail("server.session.signIn"));
    return undefined;
  }
  if (owner && who.staff.role !== "owner") {
    await reply.code(403).send(fail("server.session.ownerOnly"));
    return undefined;
  }
  return who;
}

export function setSessionCookie(reply: FastifyReply, request: FastifyRequest, token: string) {
  reply.header(
    "set-cookie",
    cookie(request, `${SESSION_COOKIE}=${token}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`),
  );
}

export function clearSessionCookie(reply: FastifyReply, request: FastifyRequest) {
  reply.header("set-cookie", cookie(request, `${SESSION_COOKIE}=; Max-Age=0`));
}

function cookie(request: FastifyRequest, value: string): string {
  const https = request.protocol === "https" || request.headers["x-forwarded-proto"] === "https";
  return `${value}; Path=/; HttpOnly; SameSite=Lax${https ? "; Secure" : ""}`;
}
