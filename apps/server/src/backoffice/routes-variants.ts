import { SKU_MAX_LENGTH, skuKey } from "@openkedai/core";
import { findCodeConflicts, loadCatalog, saveProduct } from "@openkedai/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { bumpRevision } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { scopeOf } from "./routes-session";
import { requireSignedIn } from "./session";

const variantsSchema = z.strictObject({
  variants: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(60),
        price: z.number().int().safe().nonnegative().optional(),
        sku: z.string().trim().max(SKU_MAX_LENGTH).nullable().optional(),
      }),
    )
    .min(1)
    .max(50),
});

/**
 * Make variants (ADR 0040): products named "<parent> <label>" under a parent, each taking the
 * parent's category, tax, unit and flags, and its price unless one is given.
 */
export function registerVariantRoutes(app: FastifyInstance, office: Office): void {
  app.post<{ Params: { id: string } }>(
    "/api/admin/products/:id/variants",
    async (request, reply) => {
      const body = parseBody(variantsSchema, request.body, reply);
      if (!body) return reply;
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      const scope = scopeOf(who.tenant);
      const { products } = await loadCatalog(who.tenant.db, scope);
      const parent = products.find((product) => product.id === request.params.id);
      if (!parent) return reply.code(400).send(fail("server.menu.parentMissing"));
      if (parent.parentId) return reply.code(400).send(fail("server.menu.variantOfVariant"));
      const skus = new Set<string>();
      for (const variant of body.variants) {
        if (!variant.sku) continue;
        const key = skuKey(variant.sku);
        const [conflict] = await findCodeConflicts(who.tenant.db, scope, {
          sku: variant.sku,
          barcodes: [],
        });
        if (conflict || skus.has(key)) {
          const params = { code: variant.sku, product: conflict?.productName ?? parent.name };
          return reply.code(409).send({ ...fail("server.menu.skuTaken", params), conflict });
        }
        skus.add(key);
      }
      const last = Math.max(0, ...products.map((product) => product.sortOrder));
      const ids: string[] = [];
      for (const [index, variant] of body.variants.entries()) {
        ids.push(
          await saveProduct(who.tenant.db, scope, {
            categoryId: parent.categoryId,
            name: `${parent.name} ${variant.label}`.slice(0, 100),
            price: variant.price ?? parent.price,
            taxCode: parent.taxCode,
            serviceCharge: parent.serviceCharge,
            sendToKitchen: parent.sendToKitchen,
            sortOrder: last + index + 1,
            modifierGroupIds: parent.modifierGroupIds,
            sku: variant.sku || null,
            openPrice: parent.openPrice,
            unit: parent.unit,
            tare: parent.tare,
            trackStock: parent.trackStock,
            lowStock: parent.lowStock,
            parentId: parent.id,
            variantLabel: variant.label,
          }),
        );
      }
      await bumpRevision(who.tenant, office.live);
      return { ids };
    },
  );
}
