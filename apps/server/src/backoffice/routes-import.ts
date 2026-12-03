import { createHash } from "node:crypto";
import { newProductDefaults } from "@openkedai/core";
import { costsOf, getOutlet, loadCatalog, schema, stockLevels } from "@openkedai/db";
import { and, count, eq, isNotNull, max } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { bumpRevision, catalogRevision } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { ENCODINGS } from "./import/decode";
import { FIELDS } from "./import/fields";
import { type ImportOptions, planFile } from "./import/plan-file";
import { SOURCES } from "./import/presets";
import { XLSX_LIMITS } from "./import/xlsx";
import type { ImportContext } from "./product-csv";
import { exportProductsCsv } from "./product-csv-export";
import { saveImport } from "./product-import-save";
import { scopeOf } from "./routes-session";
import { requireSignedIn, type SignedIn } from "./session";
import { mayManageStock, writeCounts } from "./stock";

/** The CSV text the back office sends, in characters (about 2 MB of UTF-8 for most menus). */
export const MAX_CSV_CHARACTERS = 2_000_000;
/** A file the back office sends as it is (base64), in bytes: an Excel file or any CSV. */
export const MAX_FILE_BYTES = 2_000_000;
const MAX_BASE64 = Math.ceil(MAX_FILE_BYTES / 3) * 4;
const BODY_LIMIT = 3 * 1024 * 1024;

const optionsSchema = z.strictObject({
  source: z.enum(SOURCES).optional(),
  encoding: z.enum(ENCODINGS).optional(),
  mapping: z
    .array(z.enum([...FIELDS, ""]))
    .max(XLSX_LIMITS.columns)
    .optional(),
});
const fileFields = {
  /** The file as text (OpenKedai's own CSV, read by the browser as UTF-8). */
  csv: z.string().optional(),
  /** The file's bytes in base64: any CSV or text encoding, or an .xlsx workbook. */
  file: z.string().optional(),
  options: optionsSchema.optional(),
};
const oneFile = (body: { csv?: string; file?: string }) =>
  (body.csv === undefined) !== (body.file === undefined);
const previewSchema = z.strictObject(fileFields).refine(oneFile);
const commitSchema = z
  .strictObject({ ...fileFields, fingerprint: z.string().min(1).max(200) })
  .refine(oneFile);

type FileBody = { csv?: string | undefined; file?: string | undefined; options?: ImportOptions };

/**
 * Product import and export (ADR 0038). The preview plans the file against the menu and gives a
 * fingerprint (the file's hash and the catalog revision); the commit plans the same file again,
 * refuses it if the menu changed since, and saves every row or none.
 */
export function registerImportRoutes(app: FastifyInstance, office: Office): void {
  const { pack } = office;

  /** The menu as the import sees it, and what saving needs besides. */
  const contextOf = async (who: SignedIn) => {
    const { db, outletId } = who.tenant;
    const scope = scopeOf(who.tenant);
    const products = schema.products;
    const ofOutlet = and(eq(products.tenantId, scope.tenantId), eq(products.outletId, outletId));
    const codes = schema.productBarcodes;
    await who.tenant.stock.catchUp();
    const [catalog, outlet, [archived], [last], [barcodeRows], onHand, costs] = await Promise.all([
      loadCatalog(db, scope),
      getOutlet(db, outletId),
      db
        .select({ n: count() })
        .from(products)
        .where(and(ofOutlet, isNotNull(products.archivedAt))),
      db
        .select({ n: max(products.sortOrder) })
        .from(products)
        .where(ofOutlet),
      db
        .select({ n: count() })
        .from(codes)
        .where(and(eq(codes.tenantId, scope.tenantId), eq(codes.outletId, outletId))),
      stockLevels(db, scope),
      costsOf(db, scope),
    ]);
    const context: ImportContext = {
      pack,
      defaults: newProductDefaults(pack, outlet?.registerMode ?? "restaurant"),
      products: catalog.products,
      archivedCount: archived?.n ?? 0,
      barcodeRows: barcodeRows?.n ?? 0,
      categories: catalog.categories,
      onHand,
      costs,
    };
    return { context, catalog, nextSortOrder: (last?.n ?? -1) + 1, scope };
  };

  /** The file and the options it was read with, against the catalog's revision. */
  const fingerprint = async (who: SignedIn, bytes: Uint8Array, options: unknown) => {
    const hash = createHash("sha256")
      .update(bytes)
      .update("\u0000")
      .update(JSON.stringify(options));
    return `${hash.digest("hex")}:${await catalogRevision(who.tenant)}`;
  };

  const tooLarge = (body: FileBody, reply: FastifyReply) =>
    (body.csv ?? "").length > MAX_CSV_CHARACTERS || (body.file ?? "").length > MAX_BASE64
      ? reply.code(413).send(fail("server.import.tooLarge"))
      : undefined;

  const bytesOf = (body: FileBody) =>
    body.file !== undefined
      ? Buffer.from(body.file, "base64")
      : Buffer.from(body.csv ?? "", "utf8");

  app.post(
    "/api/admin/products/import/preview",
    { bodyLimit: BODY_LIMIT },
    async (request, reply) => {
      const body = parseBody(previewSchema, request.body, reply);
      if (!body) return reply;
      if (tooLarge(body, reply)) return reply;
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      const { context } = await contextOf(who);
      const bytes = bytesOf(body);
      const preview = planFile(bytes, body.options ?? {}, context);
      return { ...preview, fingerprint: await fingerprint(who, bytes, preview.options) };
    },
  );

  app.post("/api/admin/products/import", { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    const body = parseBody(commitSchema, request.body, reply);
    if (!body) return reply;
    if (tooLarge(body, reply)) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const { context, catalog, nextSortOrder, scope } = await contextOf(who);
    const bytes = bytesOf(body);
    const plan = planFile(bytes, body.options ?? {}, context);
    if ((await fingerprint(who, bytes, plan.options)) !== body.fingerprint) {
      return reply.code(409).send(fail("server.import.changed"));
    }
    if (plan.fileErrors.length > 0 || plan.summary.error > 0) {
      return reply.code(400).send(fail("server.import.hasErrors"));
    }
    // A stock column counts stock: only those the outlet's stockRole lets count (ADR 0040).
    if (plan.rows.some((row) => row.stock) && !(await mayManageStock(who))) {
      return reply.code(403).send(fail("server.session.ownerOnly"));
    }
    const counts: { productId: string; counted: number }[] = [];
    const result = saveImport(
      who.tenant.db,
      scope,
      plan,
      catalog.categories,
      nextSortOrder,
      undefined,
      {
        staffId: who.staff.id,
        saved: (row, productId) => {
          if (row.stock) counts.push({ productId, counted: row.stock.counted });
        },
      },
    );
    const changed = result.created + result.updated + result.categoriesCreated > 0;
    const revision = changed
      ? await bumpRevision(who.tenant, office.live)
      : await catalogRevision(who.tenant);
    // Opening stock and recounts (ADR 0040), once the products exist.
    const stock = await writeCounts(office, who, counts, "import");
    return { ...result, revision, stockCounted: stock.lines };
  });

  app.get("/api/admin/products/export.csv", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    await who.tenant.stock.catchUp();
    const scope = scopeOf(who.tenant);
    const [catalog, outlet, onHand, costs] = await Promise.all([
      loadCatalog(who.tenant.db, scope),
      getOutlet(who.tenant.db, who.tenant.outletId),
      stockLevels(who.tenant.db, scope),
      costsOf(who.tenant.db, scope),
    ]);
    const body = exportProductsCsv(catalog.products, catalog.categories, pack, { onHand, costs });
    const name = (outlet?.code ?? "menu").replace(/[^A-Za-z0-9_-]/g, "");
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="products-${name}.csv"`)
      .send(`﻿${body}`);
  });
}
