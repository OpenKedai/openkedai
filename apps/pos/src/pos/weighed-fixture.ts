/**
 * A till for the weighed tests (ADR 0039): a fresh device set up as a shop (retail sample goods,
 * with Bananas at RM5.90/kg and scale code 101) or a café, a shift open, and helpers that add
 * products and ring them up through the till's own functions. Test support, not a test file.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gs1CheckDigit, type Order, type ScaleRule, sen } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import vectors from "@openkedai/country-my/vectors.json";
import { findStaffByPin, loadCatalog, type Product, saveProduct } from "@openkedai/db";
import { type OpenDatabase, openDatabase } from "@openkedai/db/better-sqlite3";
import { loadPosContext, type PosContext, scopeOf } from "./context";
import { addItem, openOrderWithItem } from "./orders";
import { RETAIL_OPENING } from "./retail-orders";
import { scaleRulesOf } from "./scale-settings";
import { scanCode } from "./scan";
import { buildProductIndex } from "./search";
import { setUp } from "./setup";
import { currentShift, openShift } from "./shifts";
import { readWeight } from "./weight";

export type Till = { ctx: PosContext; ownerId: string; open: OpenDatabase };

let dir: string | undefined;
let file = 0;
let till: Till | undefined;

const current = (): Till => {
  if (!till) throw new Error("startTill first");
  return till;
};

export async function startTill(kind: "retail" | "restaurant" = "retail"): Promise<Till> {
  dir ??= mkdtempSync(join(tmpdir(), "openkedai-weighed-"));
  const open = await openDatabase(join(dir, `weighed-${++file}.sqlite`));
  await setUp(open.db, malaysia, {
    outletName: "Pasar Mini",
    ownerName: "Mei Ling",
    pin: "1234",
    taxRegistrationNumber: "W10-1808-32000123",
    sampleMenu: true,
    kind,
  });
  const ctx = (await loadPosContext(open.db, open.events, malaysia)) as PosContext;
  const ownerId = (await findStaffByPin(open.db, scopeOf(ctx), "1234"))?.id ?? "";
  if (!(await currentShift(ctx))) await openShift(ctx, ownerId, sen(20000));
  till = { ctx, ownerId, open };
  return till;
}

export function closeTill(): void {
  till?.open.close();
  till = undefined;
}

export function removeTills(): void {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
}

export async function product(name: string): Promise<Product> {
  const { ctx } = current();
  const found = (await loadCatalog(ctx.db, scopeOf(ctx))).products.find((p) => p.name === name);
  if (!found) throw new Error(`no ${name}`);
  return found;
}

export async function weighed(
  name: string,
  price: number,
  taxCode: string,
  extra: { tare?: number; scaleCode?: number; serviceCharge?: boolean } = {},
): Promise<Product> {
  const { ctx } = current();
  await saveProduct(ctx.db, scopeOf(ctx), {
    categoryId: null,
    name,
    price,
    taxCode,
    serviceCharge: extra.serviceCharge ?? false,
    sendToKitchen: false,
    unit: "kg",
    tare: extra.tare ?? 0,
    scaleCode: extra.scaleCode ?? null,
  });
  return product(name);
}

export async function piece(name: string, price: number, taxCode: string, serviceCharge = false) {
  const { ctx } = current();
  await saveProduct(ctx.db, scopeOf(ctx), {
    categoryId: null,
    name,
    price,
    taxCode,
    serviceCharge,
    sendToKitchen: false,
  });
  return product(name);
}

/** The weight sheet's path: the text typed, read by `readWeight`, then `addItem`. */
export async function weigh(order: Order | null, item: Product, text: string, gross = false) {
  const { ctx, ownerId } = current();
  const entry = readWeight(text, { tare: item.tare, gross });
  if (!entry.ok) throw new Error(entry.reason);
  const choice = {
    product: item,
    modifiers: [],
    quantity: entry.quantity,
    ...(gross && { tare: item.tare }),
  };
  return order
    ? addItem(ctx, ownerId, order.id, choice)
    : openOrderWithItem(ctx, ownerId, RETAIL_OPENING, choice);
}

/** The pack's scale label rules: 21 price, 22 weight, 23 price with a check digit. */
export const RULES: ScaleRule[] = vectors.scaleLabels.rules as ScaleRule[];
export const ean = (twelve: string) => `${twelve}${gs1CheckDigit(twelve)}`;

/** A code scanned on the shop register, with the outlet's rules. */
export async function scan(code: string, order: Order | null) {
  const { ctx, ownerId } = current();
  const catalog = await loadCatalog(ctx.db, scopeOf(ctx));
  return scanCode(ctx, ownerId, {
    index: buildProductIndex(catalog.products),
    order,
    code,
    opening: RETAIL_OPENING,
    groups: catalog.modifierGroups,
    rules: await scaleRulesOf(ctx),
  });
}
