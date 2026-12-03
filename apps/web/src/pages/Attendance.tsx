import type { AttendanceDay, AttendanceSession, Attendance as Hours } from "@openkedai/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../lib/api";
import { day as dayName } from "../lib/format";
import { t } from "../lib/i18n";
import { Button } from "../ui/controls";
import { Card, Cell, ErrorNotice, Loading, Page, Table } from "../ui/layout";
import { type Period, PeriodPicker, presets } from "../ui/PeriodPicker";
import { clockTime, decimalHours, FixDialog } from "./attendance/FixDialog";

type Answer = {
  attendance: Hours;
  names: { staff: Record<string, string>; devices: Record<string, string> };
};

/**
 * Staff hours (ADR 0034): clock-ins and clock-outs from the POS by staff member and day, what's
 * missing, owners' and managers' corrections, and the CSV for payroll.
 */
export function Attendance() {
  const [period, setPeriod] = useState<Period>((presets()[2] as { period: Period }).period);
  const [fixing, setFixing] = useState<{ session?: AttendanceSession } | null>(null);
  const query = useQuery({
    queryKey: ["reports", "attendance", period],
    queryFn: () => get<Answer>(`/api/admin/reports/attendance?from=${period.from}&to=${period.to}`),
    placeholderData: keepPreviousData,
    enabled: period.from <= period.to,
  });
  const answer = query.data;
  const nameOf = (id: string) => answer?.names.staff[id] ?? id;
  const byStaff = new Map<string, AttendanceDay[]>();
  for (const day of answer?.attendance.days ?? []) {
    byStaff.set(day.staffId, [...(byStaff.get(day.staffId) ?? []), day]);
  }

  return (
    <Page
      title={t("office.attendance.title")}
      actions={
        <>
          <Button onClick={() => setFixing({})}>{t("office.attendance.newTime")}</Button>
          <a
            download
            href={`/api/admin/export/attendance.csv?from=${period.from}&to=${period.to}`}
            className="inline-flex min-h-10 items-center rounded-lg bg-raised px-4 text-sm font-medium ring-1 ring-control hover:bg-hover"
          >
            {t("office.attendance.export")}
          </a>
        </>
      }
    >
      <Card>
        <PeriodPicker period={period} onChange={setPeriod} />
        <p className="mt-3 text-sm text-muted">{t("office.attendance.intro")}</p>
        <p className="mt-1 text-xs text-quiet">{t("office.attendance.note")}</p>
      </Card>
      <ErrorNotice error={query.error} />
      {!answer ? (
        query.isLoading && <Loading />
      ) : byStaff.size === 0 ? (
        <Card>
          <p className="text-sm text-quiet">{t("office.attendance.empty")}</p>
        </Card>
      ) : (
        [...byStaff].map(([staffId, days]) => (
          <Card
            key={staffId}
            title={nameOf(staffId)}
            actions={
              <span className="text-sm tabular-nums text-ink-soft">
                {t("office.attendance.total")}:{" "}
                {decimalHours(days.reduce((total, day) => total + day.minutes, 0))}
              </span>
            }
          >
            <Table
              head={[
                t("office.attendance.date"),
                t("office.attendance.times"),
                { label: t("office.attendance.hours"), numeric: true },
              ]}
            >
              {days.map((day) => (
                <tr key={day.date}>
                  {/* Fixed widths, so the columns line up from one staff member's card to the next. */}
                  <Cell className="w-44 whitespace-nowrap">{dayName(day.date)}</Cell>
                  <Cell>
                    <ul className="space-y-1">
                      {day.sessions.map((session) => (
                        <SessionItem
                          key={(session.in ?? session.out)?.eventId}
                          session={session}
                          onFix={() => setFixing({ session })}
                        />
                      ))}
                    </ul>
                  </Cell>
                  <Cell numeric className="w-24">
                    {decimalHours(day.minutes)}
                  </Cell>
                </tr>
              ))}
            </Table>
          </Card>
        ))
      )}
      {answer && answer.attendance.removed.length > 0 && (
        <Card title={t("office.attendance.removed")}>
          <ul className="space-y-1 text-sm text-muted">
            {answer.attendance.removed.map((punch) => (
              <li key={punch.eventId}>
                {t("office.attendance.removedBy", {
                  time: `${punch.at.slice(0, 10)} ${clockTime(punch.at)}`,
                  name: nameOf(punch.removedBy.by),
                  reason: punch.removedBy.reason,
                })}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {fixing && (
        <FixDialog
          session={fixing.session}
          date={period.to}
          names={answer?.names.staff ?? {}}
          onClose={() => setFixing(null)}
        />
      )}
    </Page>
  );
}

function SessionItem({ session, onFix }: { session: AttendanceSession; onFix: () => void }) {
  const flag =
    session.status === "missing_in"
      ? t("office.attendance.missingIn")
      : session.status === "missing_out"
        ? t("office.attendance.missingOut")
        : session.status === "open"
          ? t("office.attendance.open")
          : null;
  const corrected = session.in?.correction ?? session.out?.correction;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="tabular-nums">
        {session.in ? clockTime(session.in.at) : "—"} –{" "}
        {session.out ? clockTime(session.out.at) : "—"}
      </span>
      {flag && (
        <span
          className={`rounded px-1.5 py-0.5 text-xs font-medium ${session.status === "open" ? "bg-success-soft text-success-ink" : "bg-danger-soft text-danger"}`}
        >
          {flag}
        </span>
      )}
      {corrected && (
        <span
          className="rounded bg-sunken px-1.5 py-0.5 text-xs text-muted"
          title={corrected.reason}
        >
          {t("office.attendance.corrected")}
        </span>
      )}
      <button
        type="button"
        onClick={onFix}
        className="-my-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary-soft hover:text-primary-strong"
      >
        {t("office.attendance.fix")}
      </button>
    </li>
  );
}
