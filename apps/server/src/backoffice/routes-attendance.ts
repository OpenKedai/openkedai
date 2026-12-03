import type { Period } from "@openkedai/core";
import { payloadSchemas } from "@openkedai/events";
import type { FastifyInstance, FastifyReply } from "fastify";
import { parseBody } from "../http-kit";
import { fail } from "../messages";
import { attendanceFor, correctAttendance, staffSalesFor } from "./attendance";
import type { Office } from "./context";
import { attendanceCsv, staffSalesCsv } from "./csv-staff";
import { namesOf, periodOf } from "./reports";
import { requireSignedIn } from "./session";

type PeriodQuery = { Querystring: { from?: string; to?: string } };

/**
 * Staff hours and sales by staff (ADR 0034): reports and CSV exports for a period, and owners'
 * and managers' corrections to attendance. Computed from events, never stored.
 */
export function registerAttendanceRoutes(app: FastifyInstance, office: Office): void {
  app.get<PeriodQuery>("/api/admin/reports/attendance", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const period = periodOf(request.query);
    if (typeof period === "string") return reply.code(400).send({ error: period });
    return {
      attendance: await attendanceFor(who.tenant, period, office.now()),
      names: await namesOf(who.tenant),
    };
  });

  app.get<PeriodQuery>("/api/admin/reports/staff-sales", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const period = periodOf(request.query);
    if (typeof period === "string") return reply.code(400).send({ error: period });
    return {
      staff: await staffSalesFor(who.tenant, period),
      names: await namesOf(who.tenant),
      currency: office.pack.currency,
    };
  });

  app.post("/api/admin/attendance/corrections", async (request, reply) => {
    const body = parseBody(payloadSchemas["staff.attendance_corrected"], request.body, reply);
    if (!body) return reply;
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    if (!body.add && body.remove === undefined) {
      return reply.code(400).send(fail("server.invalidRequest"));
    }
    const problem = await correctAttendance(office, who.tenant, who.staff.id, body);
    if (problem)
      return reply.code(problem === "server.staff.notFound" ? 404 : 400).send(fail(problem));
    return { saved: true };
  });

  // Static paths, so they win over the order exports' `/api/admin/export/:kind`.
  app.get<PeriodQuery>("/api/admin/export/attendance.csv", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const period = periodOf(request.query);
    if (typeof period === "string") return reply.code(400).send({ error: period });
    const result = await attendanceFor(who.tenant, period, office.now());
    return sendCsv(reply, "attendance", period, attendanceCsv(result, await namesOf(who.tenant)));
  });

  app.get<PeriodQuery>("/api/admin/export/staff-sales.csv", async (request, reply) => {
    const who = await requireSignedIn(request, reply, office);
    if (!who) return reply;
    const period = periodOf(request.query);
    if (typeof period === "string") return reply.code(400).send({ error: period });
    const rows = await staffSalesFor(who.tenant, period);
    const body = staffSalesCsv(rows, await namesOf(who.tenant), office.pack);
    return sendCsv(reply, "staff-sales", period, body);
  });
}

function sendCsv(reply: FastifyReply, kind: string, period: Period, body: string) {
  return reply
    .header("content-type", "text/csv; charset=utf-8")
    .header(
      "content-disposition",
      `attachment; filename="openkedai-${kind}-${period.from}-to-${period.to}.csv"`,
    )
    .send(`﻿${body}`);
}
