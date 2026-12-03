import { type Money, parseMoney } from "@openkedai/core";
import {
  listStaff,
  type Outlet,
  type Product,
  type StaffMember,
  updateOutlet,
} from "@openkedai/db";
import { currentOutlet, type PosContext, scopeOf } from "./context";

/**
 * Prices keyed in at the till (ADR 0038): an open-price product or a custom amount. Who may do it
 * is the outlet's `openPriceRole`, the lowest role allowed; cashiers by default, so a cashier can
 * sell an item without a barcode.
 */
export type StaffRole = StaffMember["role"];

export const ROLE_RANK: Record<StaffRole, number> = { cashier: 0, manager: 1, owner: 2 };

export const PRICE_ROLES: readonly StaffRole[] = ["cashier", "manager", "owner"];

/** The largest price a cashier may key in, so a slip of the finger can't ring up millions. */
export const MAX_ENTERED_PRICE = 10_000_000; // RM 100,000.00 in sen

export function mayEnterPrice(
  outlet: Pick<Outlet, "openPriceRole">,
  staff: Pick<StaffMember, "role">,
): boolean {
  const lowest = ROLE_RANK[outlet.openPriceRole] ?? ROLE_RANK.cashier;
  return (ROLE_RANK[staff.role] ?? -1) >= lowest;
}

export class PriceEntryNotAllowedError extends Error {
  readonly role: StaffRole;

  constructor(role: StaffRole) {
    super(`Only ${role}s and above may enter prices at the till`);
    this.name = "PriceEntryNotAllowedError";
    this.role = role;
  }
}

/** An open-price item or a custom amount without a price above zero, or a price out of range. */
export class PriceRequiredError extends Error {
  constructor() {
    super("Enter a price above zero");
    this.name = "PriceRequiredError";
  }
}

export async function assertMayEnterPrice(ctx: PosContext, staffId: string): Promise<void> {
  const [outlet, members] = await Promise.all([
    currentOutlet(ctx),
    listStaff(ctx.db, scopeOf(ctx)),
  ]);
  const member = members.find((candidate) => candidate.id === staffId);
  if (!member || !mayEnterPrice(outlet, member)) {
    throw new PriceEntryNotAllowedError(outlet.openPriceRole);
  }
}

/** What a price typed into the price sheet reads as. */
export type EnteredPrice =
  | { kind: "ok"; amount: Money }
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "tooHigh" };

/**
 * Reads a price typed at the till through the money module: above zero and at most
 * `MAX_ENTERED_PRICE`. A comma counts only as a thousands separator ("1,299.90"): `parseMoney`
 * refuses "3,45", so a decimal comma is never read as a price a hundred times larger.
 */
export function readEnteredPrice(text: string, minorUnits: number): EnteredPrice {
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "empty" };
  const parsed = parseMoney(trimmed, minorUnits);
  if (parsed === null) {
    // Plain digits too many to hold exactly are far over the limit, not a typo.
    return { kind: /^\d{13,}(\.\d*)?$/.test(trimmed) ? "tooHigh" : "invalid" };
  }
  if (parsed <= 0) return { kind: "invalid" };
  if (parsed > MAX_ENTERED_PRICE) return { kind: "tooHigh" };
  return { kind: "ok", amount: parsed };
}

export function assertEnteredPrice(price: Money | undefined): asserts price is Money {
  if (price === undefined || !Number.isInteger(price) || price <= 0 || price > MAX_ENTERED_PRICE) {
    throw new PriceRequiredError();
  }
}

/**
 * Checks the price of an item about to be added: an open-price product needs one, entered by
 * someone allowed to; any other product takes its own price and refuses one.
 */
export async function checkItemPrice(
  ctx: PosContext,
  staffId: string,
  product: Pick<Product, "openPrice">,
  price: Money | undefined,
): Promise<void> {
  if (!product.openPrice) {
    if (price !== undefined) throw new Error("Only an open-price item takes a price at the till");
    return;
  }
  assertEnteredPrice(price);
  await assertMayEnterPrice(ctx, staffId);
}

export async function setOpenPriceRole(ctx: PosContext, role: StaffRole): Promise<void> {
  await updateOutlet(ctx.db, ctx.outletId, { openPriceRole: role });
}
