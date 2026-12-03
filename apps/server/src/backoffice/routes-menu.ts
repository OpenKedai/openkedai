import {
  CUSTOM_PRODUCT_ID,
  MAX_MEASURED_QUANTITY,
  MAX_SCALE_CODE,
  MAX_STOCK_QUANTITY,
  MEASURE_UNITS,
  type Money,
  newProductDefaults,
  normalizeCode,
  SKU_MAX_LENGTH,
} from "@openkedai/core";
import {
  archive,
  costsOf,
  duplicateScaleCodes,
  duplicateSkus,
  findCodeConflicts,
  getOutlet,
  loadCatalog,
  saveCategory,
  saveModifierGroup,
  saveProduct,
  schema,
  setCost,
  VariantError,
} from "@openkedai/db";
import { eq } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { bumpRevision } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { scopeOf } from "./routes-session";
import { requireSignedIn, type SignedIn } from "./session";

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(100);
const sen = z.number().int().safe();

const categorySchema = z.strictObject({
  id: id.optional(),
  name,
  color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  sortOrder: z.number().int().optional(),
});

const productSchema = z.strictObject({
  // `custom` marks custom amount lines (ADR 0038): a product with it would never reach the kitchen.
  id: id.refine((value) => value !== CUSTOM_PRODUCT_ID, "Reserved product id").optional(),
  categoryId: id.nullable(),
  name,
  price: sen.nonnegative(),
  taxCode: z.string().min(1).max(20),
  serviceCharge: z.boolean().optional(),
  sendToKitchen: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  modifierGroupIds: z.array(id).max(20).optional(),
  // ADR 0038. Left out keeps what the product has.
  sku: z.string().trim().max(SKU_MAX_LENGTH).nullable().optional(),
  barcodes: z.array(z.string().max(64)).max(20).optional(),
  openPrice: z.boolean().optional(),
  // ADR 0039. Left out keeps what the product has.
  unit: z.enum(MEASURE_UNITS).nullable().optional(),
  tare: z.number().int().min(0).max(MAX_MEASURED_QUANTITY).optional(),
  scaleCode: z.number().int().min(1).max(MAX_SCALE_CODE).nullable().optional(),
  // ADR 0040. Left out keeps what the product has; a cost null removes it.
  trackStock: z.boolean().optional(),
  lowStock: z.number().int().min(0).max(MAX_STOCK_QUANTITY).nullable().optional(),
  parentId: id.nullable().optional(),
  variantLabel: z.string().trim().max(60).nullable().optional(),
  cost: sen.nonnegative().nullable().optional(),
});

/** The answer to a variant rule broken on save (ADR 0040). */
export const VARIANT_KEYS = {
  variantOfVariant: "server.menu.variantOfVariant",
  parentHasVariants: "server.menu.parentHasVariants",
  parentMissing: "server.menu.parentMissing",
  selfParent: "server.menu.variantOfVariant",
} as const;

const modifierGroupSchema = z.strictObject({
  id: id.optional(),
  name,
  minSelect: z.number().int().min(0).max(50).optional(),
  maxSelect: z.number().int().min(1).max(50).optional(),
  sortOrder: z.number().int().optional(),
  modifiers: z
    .array(
      z.strictObject({
        id: id.optional(),
        name,
        price: sen,
        per: z.enum(["unit", "line"]).optional(),
      }),
    )
    .max(50),
});

/**
 * The menu editor (M7): categories, products with tax codes and prices, and
 * modifier groups. Every change bumps the catalog revision, so devices fetch
 * it at once (ADR 0019).
 */
const CONFLICT_KEYS = {
  sku: "server.menu.skuTaken",
  barcode: "server.menu.barcodeTaken",
  scaleCode: "server.menu.scaleCodeTaken",
} as const;

/** What a stored product has of the rule "no unit with an open price" (ADR 0039). */
async function storedMeasure(who: SignedIn, id: string) {
  const products = schema.products;
  const [row] = await who.tenant.db
    .select({ unit: products.unit, openPrice: products.openPrice })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  return row;
}

export function registerMenuRoutes(app: FastifyInstance, office: Office): void {
  const { pack } = office;

  /** Runs a change for a signed-in owner or manager, then tells the devices. */
  const change = async <T>(
    request: FastifyRequest,
    reply: FastifyReply,
    run: (who: SignedIn) => Promise<T | FastifyReply>,
  ) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const result = await run(who);
    if (result !== reply) await bumpRevision(who.tenant, office.live);
    return result;
  };

  app.get("/api/admin/menu", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const scope = scopeOf(who.tenant);
    const outlet = await getOutlet(who.tenant.db, who.tenant.outletId);
    const catalog = await loadCatalog(who.tenant.db, scope);
    // Costs are added here only: the back office is the one place they are shown (ADR 0040).
    const costs = await costsOf(who.tenant.db, scope);
    return {
      ...catalog,
      products: catalog.products.map((product) => ({
        ...product,
        cost: costs.get(product.id) ?? null,
      })),
      taxCodes: pack.taxCodes,
      currency: pack.currency,
      productDefaults: newProductDefaults(pack, outlet?.registerMode ?? "restaurant"),
      duplicateSkus: await duplicateSkus(who.tenant.db, scope),
      duplicateScaleCodes: await duplicateScaleCodes(who.tenant.db, scope),
    };
  });

  app.post("/api/admin/categories", async (request, reply) => {
    const body = parseBody(categorySchema, request.body, reply);
    if (!body) return reply;
    return change(request, reply, async (who) => ({
      id: await saveCategory(who.tenant.db, scopeOf(who.tenant), body),
    }));
  });

  app.post("/api/admin/products", async (request, reply) => {
    const body = parseBody(productSchema, request.body, reply);
    if (!body) return reply;
    if (!pack.taxCodes.some((code) => code.code === body.taxCode)) {
      return reply.code(400).send(fail("server.menu.taxCode", { code: body.taxCode }));
    }
    // Every code in its stored form (ADR 0038): a UPC-A is kept as its EAN-13.
    const barcodes: string[] = [];
    for (const raw of body.barcodes ?? []) {
      const normalized = normalizeCode(raw);
      if (!normalized.ok) {
        const params = { code: raw.trim(), reason: normalized.reason };
        // A receipt's code (ADR 0042) has its own words: it's valid, just not an item's.
        const key =
          normalized.reason === "reserved"
            ? "server.menu.barcodeReserved"
            : "server.menu.barcodeInvalid";
        return reply.code(400).send({ ...fail(key, params), ...params });
      }
      if (!barcodes.includes(normalized.code)) barcodes.push(normalized.code);
    }
    const sku = body.sku === undefined ? undefined : body.sku || null;
    return change(request, reply, async (who) => {
      const scope = scopeOf(who.tenant);
      // A unit and an open price never go together, counting what the product already has.
      const stored = body.id === undefined ? undefined : await storedMeasure(who, body.id);
      const unit = body.unit === undefined ? (stored?.unit ?? null) : body.unit;
      if (unit && (body.openPrice ?? stored?.openPrice ?? false)) {
        return reply.code(400).send(fail("server.menu.measuredOpenPrice"));
      }
      const conflicts = await findCodeConflicts(who.tenant.db, scope, {
        ...(body.id !== undefined && { productId: body.id }),
        sku: sku ?? null,
        barcodes,
        ...(body.scaleCode !== undefined && { scaleCode: body.scaleCode }),
      });
      const [conflict] = conflicts;
      if (conflict) {
        const params = { code: conflict.code, product: conflict.productName };
        const key = CONFLICT_KEYS[conflict.kind];
        return reply.code(409).send({ ...fail(key, params), conflict });
      }
      // A new product without these takes the outlet's register defaults (ADR 0038).
      const defaults =
        body.id === undefined
          ? newProductDefaults(
              pack,
              (await getOutlet(who.tenant.db, who.tenant.outletId))?.registerMode ?? "restaurant",
            )
          : undefined;
      const { cost, ...fields } = body;
      const input = {
        ...(defaults && {
          serviceCharge: defaults.serviceCharge,
          sendToKitchen: defaults.sendToKitchen,
        }),
        ...fields,
        ...(sku !== undefined && { sku }),
        ...(body.barcodes !== undefined && { barcodes }),
      };
      let saved: string;
      try {
        saved = await saveProduct(who.tenant.db, scope, input);
      } catch (error) {
        if (!(error instanceof VariantError)) throw error;
        return reply.code(400).send(fail(VARIANT_KEYS[error.problem]));
      }
      if (cost !== undefined) {
        await setCost(who.tenant.db, scope, {
          productId: saved,
          cost: cost === null ? null : (cost as Money),
          source: "form",
          staffId: who.staff.id,
          at: office.now().toISOString(),
        });
      }
      return { id: saved };
    });
  });

  app.post("/api/admin/modifier-groups", async (request, reply) => {
    const body = parseBody(modifierGroupSchema, request.body, reply);
    if (!body) return reply;
    if ((body.minSelect ?? 0) > (body.maxSelect ?? 1)) {
      return reply.code(400).send(fail("server.menu.minMax"));
    }
    return change(request, reply, async (who) => ({
      id: await saveModifierGroup(who.tenant.db, scopeOf(who.tenant), body),
    }));
  });

  const tables = {
    categories: schema.categories,
    products: schema.products,
    "modifier-groups": schema.modifierGroups,
  } as const;
  for (const [path, table] of Object.entries(tables)) {
    // Archived, not deleted: past orders keep their own copies of names and prices.
    app.delete<{ Params: { id: string } }>(`/api/admin/${path}/:id`, async (request, reply) =>
      change(request, reply, async (who) => {
        await archive(who.tenant.db, scopeOf(who.tenant), table, [request.params.id]);
        return { id: request.params.id, archived: true };
      }),
    );
  }
}
