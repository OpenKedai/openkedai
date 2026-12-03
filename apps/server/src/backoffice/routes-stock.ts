import { createHash } from "node:crypto";
import {
  MAX_STOCK_LINES,
  MAX_STOCK_QUANTITY,
  type Money,
  STOCK_REASONS,
  sen,
} from "@openkedai/core";
import {
  listStaff,
  loadCatalog,
  schema,
  stockHistoryBetween,
  stockHistoryOf,
  stockLevels,
  variantGroups,
} from "@openkedai/db";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { parseBody } from "../http-kit";
import { catalogRevision, listDevices } from "../hub";
import { fail } from "../messages";
import type { Office } from "./context";
import { BACK_OFFICE_DEVICE_ID } from "./office-events";
import { MAX_CSV_CHARACTERS } from "./routes-import";
import { scopeOf } from "./routes-session";
import { requireSignedIn, type SignedIn } from "./session";
import {
  adjust,
  mayManageStock,
  receive,
  type StockFilter,
  type StockProblem,
  setCounts,
  stockPage,
  writeCounts,
} from "./stock";
import { planCounts, stockLevelsCsv, stockMovementsCsv } from "./stock-csv";

const id = z.string().min(1).max(64);
const note = z.string().trim().max(500).optional();
const eachProductOnce = (lines: { productId: string }[]) =>
  new Set(lines.map((line) => line.productId)).size === lines.length;
const cost = z
  .number()
  .int()
  .min(0)
  .max(Number.MAX_SAFE_INTEGER)
  .transform((value): Money => sen(value));

const receiveSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        productId: id,
        quantity: z.number().int().min(1).max(MAX_STOCK_QUANTITY),
        cost: cost.nullable().optional(),
      }),
    )
    .min(1)
    .max(MAX_STOCK_LINES)
    .refine(eachProductOnce, "Each product once"),
  supplier: z.string().trim().max(200).optional(),
  reference: z.string().trim().max(100).optional(),
  note,
});
const adjustSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        productId: id,
        delta: z
          .number()
          .int()
          .min(-MAX_STOCK_QUANTITY)
          .max(MAX_STOCK_QUANTITY)
          .refine((delta) => delta !== 0, "Not zero"),
      }),
    )
    .min(1)
    .max(MAX_STOCK_LINES)
    .refine(eachProductOnce, "Each product once"),
  reason: z.enum(STOCK_REASONS),
  note,
});
const countsSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({ productId: id, counted: z.number().int().min(0).max(MAX_STOCK_QUANTITY) }),
    )
    .min(1)
    .max(5000)
    .refine(eachProductOnce, "Each product once"),
  note,
  source: z.enum(["office", "product"]).optional(),
});
const csvPreviewSchema = z.strictObject({ csv: z.string().max(MAX_CSV_CHARACTERS) });
const csvCommitSchema = z.strictObject({
  csv: z.string().max(MAX_CSV_CHARACTERS),
  fingerprint: z.string().min(1).max(200),
  note,
});
const FILTERS = ["all", "low", "negative"] as const;
/** A device not seen for this long may hold sales a count can't know about (ADR 0040). */
const STALE_MS = 60 * 60_000;
const BODY_LIMIT = 3 * 1024 * 1024;

/**
 * The back office's stock API (ADR 0040): the stock page, receiving, adjusting, counting one by
 * one and by CSV, a product's movements and the exports. Every route catches stock up first.
 */
export function registerStockRoutes(app: FastifyInstance, office: Office): void {
  const minorUnits = office.pack.currency.minorUnits;
  const answer = (reply: FastifyReply, result: object | StockProblem) =>
    "status" in result && "key" in result
      ? reply.code(result.status).send(fail(result.key, result.params))
      : result;

  /** The products a stock take file can name, the parents with variants, and the levels now. */
  const countContext = async (who: SignedIn) => {
    await who.tenant.stock.catchUp();
    const scope = scopeOf(who.tenant);
    const { products } = await loadCatalog(who.tenant.db, scope);
    const hasVariants = new Set(variantGroups(products).keys());
    const levels = await stockLevels(who.tenant.db, scope);
    return { products, hasVariants, levels };
  };
  const fingerprint = async (who: SignedIn, text: string) =>
    `${createHash("sha256").update(text).digest("hex")}:${await catalogRevision(who.tenant)}`;
  const staleDevices = async (who: SignedIn) => {
    const now = office.now().getTime();
    return (await listDevices(who.tenant, office.registry))
      .filter((device) => device.kind === "device" && device.removedAt === null)
      .filter((device) => !device.lastSeenAt || now - Date.parse(device.lastSeenAt) > STALE_MS)
      .map((device) => ({ name: device.name, lastSeenAt: device.lastSeenAt }));
  };
  const names = async (who: SignedIn) => {
    const scope = scopeOf(who.tenant);
    const [staff, devices, catalog] = await Promise.all([
      listStaff(who.tenant.db, scope),
      who.tenant.db.select().from(schema.devices),
      loadCatalog(who.tenant.db, scope),
    ]);
    return {
      staff: new Map(staff.map((member) => [member.id, member.name])),
      devices: new Map(devices.map((device) => [device.id, device.name])),
      products: new Map(catalog.products.map((product) => [product.id, product.name])),
    };
  };

  app.get<{ Querystring: { filter?: string; q?: string } }>(
    "/api/admin/stock",
    async (request, reply) => {
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      const filter = (FILTERS as readonly string[]).includes(request.query.filter ?? "")
        ? (request.query.filter as StockFilter)
        : "all";
      return stockPage(who, filter, request.query.q ?? "", office.now());
    },
  );

  app.post("/api/admin/stock/receive", async (request, reply) => {
    const body = parseBody(receiveSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return answer(reply, await receive(office, who, body));
  });

  app.post("/api/admin/stock/adjust", async (request, reply) => {
    const body = parseBody(adjustSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return answer(
      reply,
      await adjust(office, who, {
        lines: body.lines,
        reason: body.reason,
        ...(body.note && { note: body.note }),
      }),
    );
  });

  app.post("/api/admin/stock/counts", async (request, reply) => {
    const body = parseBody(countsSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    return answer(
      reply,
      await setCounts(office, who, {
        lines: body.lines,
        source: body.source ?? "office",
        ...(body.note && { note: body.note }),
      }),
    );
  });

  app.post("/api/admin/stock/count/preview", { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    const body = parseBody(csvPreviewSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const { products, hasVariants, levels } = await countContext(who);
    return {
      ...planCounts(body.csv, products, hasVariants, levels),
      fingerprint: await fingerprint(who, body.csv),
      staleDevices: await staleDevices(who),
    };
  });

  app.post("/api/admin/stock/count", { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    const body = parseBody(csvCommitSchema, request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    if (!(await mayManageStock(who))) {
      return reply.code(403).send(fail("server.session.ownerOnly"));
    }
    const { products, hasVariants, levels } = await countContext(who);
    if ((await fingerprint(who, body.csv)) !== body.fingerprint) {
      return reply.code(409).send(fail("server.import.changed"));
    }
    const plan = planCounts(body.csv, products, hasVariants, levels);
    if (plan.fileErrors.length > 0 || plan.summary.error > 0) {
      return reply.code(400).send(fail("server.import.hasErrors"));
    }
    const lines = plan.rows.map((row) => ({
      productId: row.productId as string,
      counted: row.counted as number,
    }));
    return writeCounts(office, who, lines, "csv", body.note);
  });

  app.get<{ Params: { id: string }; Querystring: { before?: string; limit?: string } }>(
    "/api/admin/stock/products/:id/movements",
    async (request, reply) => {
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      await who.tenant.stock.catchUp();
      const limit = Number(request.query.limit ?? 50);
      const page = await stockHistoryOf(who.tenant.db, scopeOf(who.tenant), request.params.id, {
        ...(request.query.before && { before: request.query.before }),
        limit: Number.isInteger(limit) ? limit : 50,
      });
      const { staff, devices } = await names(who);
      return {
        rows: page.rows.map((row) => ({
          ...row,
          staffName: staff.get(row.staffId) ?? row.staffId,
          deviceName:
            row.deviceId && row.deviceId !== BACK_OFFICE_DEVICE_ID
              ? (devices.get(row.deviceId) ?? null)
              : null,
        })),
        more: page.more,
      };
    },
  );

  app.get<{ Querystring: { filter?: string } }>(
    "/api/admin/stock/export.csv",
    async (request, reply) => {
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      const filter = (FILTERS as readonly string[]).includes(request.query.filter ?? "")
        ? (request.query.filter as StockFilter)
        : "all";
      const page = await stockPage(who, filter, "", office.now());
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename="stock-${page.asOf.slice(0, 10)}.csv"`)
        .send(`﻿${stockLevelsCsv(page.rows, minorUnits)}`);
    },
  );

  app.get<{ Querystring: { from?: string; to?: string } }>(
    "/api/admin/stock/movements.csv",
    async (request, reply) => {
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      const date = /^\d{4}-\d{2}-\d{2}$/;
      const { from = "", to = "" } = request.query;
      if (!date.test(from) || !date.test(to) || from > to) {
        return reply.code(400).send(fail("server.invalidRequest"));
      }
      await who.tenant.stock.catchUp();
      const rows = await stockHistoryBetween(who.tenant.db, scopeOf(who.tenant), from, to);
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header(
          "content-disposition",
          `attachment; filename="stock-movements-${from}-to-${to}.csv"`,
        )
        .send(`﻿${stockMovementsCsv(rows, await names(who))}`);
    },
  );
}
