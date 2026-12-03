import type { FastifyInstance } from "fastify";
import { fail } from "../messages";
import type { Office } from "./context";
import { EXPORTS, type ExportKind, exportCsv } from "./csv";
import {
  namesOf,
  ordersIn,
  periodOf,
  recentShiftIds,
  salesReportFor,
  shiftReportFor,
} from "./reports";
import { requireSignedIn } from "./session";

type PeriodQuery = { Querystring: { from?: string; to?: string } };

/** Reports, Z-report history and CSV export (M7). Computed from events, never stored (ADR 0017). */
export function registerReportRoutes(app: FastifyInstance, office: Office): void {
  app.get<PeriodQuery>("/api/admin/reports/sales", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const period = periodOf(request.query);
    if (typeof period === "string") return reply.code(400).send({ error: period });
    return {
      report: await salesReportFor(who.tenant, period),
      currency: office.pack.currency,
    };
  });

  app.get<{ Querystring: { limit?: string } }>(
    "/api/admin/reports/shifts",
    async (request, reply) => {
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      const limit = Math.min(
        100,
        Math.max(1, Number.parseInt(request.query.limit ?? "", 10) || 30),
      );
      const reports = [];
      for (const shiftId of await recentShiftIds(who.tenant, limit)) {
        const report = await shiftReportFor(who.tenant, shiftId);
        if (report) reports.push(report);
      }
      return { shifts: reports, names: await namesOf(who.tenant), currency: office.pack.currency };
    },
  );

  app.get<{ Params: { id: string } }>("/api/admin/reports/shifts/:id", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const report = await shiftReportFor(who.tenant, request.params.id);
    if (!report) return reply.code(404).send(fail("server.report.noShift"));
    return { report, names: await namesOf(who.tenant), currency: office.pack.currency };
  });

  app.get<PeriodQuery & { Params: { kind: string } }>(
    "/api/admin/export/:kind",
    async (request, reply) => {
      const who = await requireSignedIn(request, reply, office);
      if (!who) return reply;
      const kind = request.params.kind.replace(/\.csv$/, "") as ExportKind;
      if (!EXPORTS.includes(kind)) return reply.code(404).send(fail("server.report.noExport"));
      const period = periodOf(request.query);
      if (typeof period === "string") return reply.code(400).send({ error: period });
      const orders = await ordersIn(who.tenant, period);
      const body = exportCsv(kind, orders, period, await namesOf(who.tenant), office.pack);
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header(
          "content-disposition",
          `attachment; filename="openkedai-${kind}-${period.from}-to-${period.to}.csv"`,
        )
        .send(`﻿${body}`);
    },
  );
}
