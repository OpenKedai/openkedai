import type { ShiftReport } from "@openkedai/core";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { get } from "../lib/api";
import { type Currency, dateTime, money, percent } from "../lib/format";
import { t } from "../lib/i18n";
import { Card, Cell, ErrorNotice, Loading, Page, Table } from "../ui/layout";

type Names = { staff: Record<string, string>; devices: Record<string, string> };

/** Every device's shifts, newest first: X-reports while open, Z-reports once closed. */
export function Shifts() {
  const query = useQuery({
    queryKey: ["shifts"],
    queryFn: () =>
      get<{ shifts: ShiftReport[]; names: Names; currency: Currency }>("/api/admin/reports/shifts"),
  });
  const data = query.data;
  return (
    <Page title={t("office.shifts.title")}>
      <ErrorNotice error={query.error} />
      {!data ? (
        query.isLoading && <Loading />
      ) : data.shifts.length === 0 ? (
        <Card>
          <p className="text-sm text-quiet">{t("office.shifts.empty")}</p>
        </Card>
      ) : (
        <Card>
          <Table
            head={[
              t("office.shifts.device"),
              { label: t("office.shifts.number"), numeric: true },
              t("office.shifts.opened"),
              t("office.shifts.closed"),
              { label: t("office.shifts.sales"), numeric: true },
              { label: t("office.shifts.variance"), numeric: true },
            ]}
          >
            {data.shifts.map((shift) => (
              <tr key={shift.shiftId}>
                <Cell>
                  <Link
                    to="/shifts/$shiftId"
                    params={{ shiftId: shift.shiftId }}
                    className="font-medium text-primary hover:underline"
                  >
                    {data.names.devices[shift.deviceId] ?? shift.deviceId}
                  </Link>
                </Cell>
                <Cell numeric>{shift.number}</Cell>
                <Cell>{dateTime(shift.opened.at)}</Cell>
                <Cell>{shift.closed ? dateTime(shift.closed.at) : t("office.shifts.open")}</Cell>
                <Cell numeric>{money(shift.sales.total, data.currency)}</Cell>
                <Cell numeric className={(shift.cash.variance ?? 0) < 0 ? "text-danger" : ""}>
                  {shift.cash.variance === undefined
                    ? ""
                    : money(shift.cash.variance, data.currency)}
                </Cell>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </Page>
  );
}

export function ShiftDetail() {
  const { shiftId } = useParams({ from: "/signed-in/shifts/$shiftId" });
  const query = useQuery({
    queryKey: ["shifts", shiftId],
    queryFn: () =>
      get<{ report: ShiftReport; names: Names; currency: Currency }>(
        `/api/admin/reports/shifts/${encodeURIComponent(shiftId)}`,
      ),
  });
  if (!query.data) {
    return (
      <Page title={t("office.shifts.title")}>
        <ErrorNotice error={query.error} />
        {query.isLoading && <Loading />}
      </Page>
    );
  }
  const { report, names, currency } = query.data;
  const m = (amount: number) => money(amount, currency);
  const who = (id: string) => names.staff[id] ?? id;
  return (
    <Page
      title={`${names.devices[report.deviceId] ?? report.deviceId} · ${t("office.shifts.report", { kind: report.kind, number: report.number })}`}
      actions={
        <Link to="/shifts" className="text-sm font-medium text-primary hover:underline">
          {t("office.back")}
        </Link>
      }
    >
      <Card>
        <p className="text-sm text-muted">
          {t("office.shifts.opened")}: {dateTime(report.opened.at)}{" "}
          {t("office.shifts.by", { name: who(report.opened.by) })}
          {report.closed && (
            <>
              <br />
              {t("office.shifts.closed")}: {dateTime(report.closed.at)}{" "}
              {t("office.shifts.by", { name: who(report.closed.by) })}
            </>
          )}
        </p>
      </Card>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title={t("office.reports.sales")}>
          <dl className="divide-y divide-border-soft text-sm">
            <Line label={t("office.reports.orders")} value={String(report.sales.orders)} />
            <Line label={t("office.reports.itemsTotal")} value={m(report.sales.itemsTotal)} />
            <Line
              label={t("office.reports.discounts", { count: report.discounts.count })}
              value={m(report.discounts.amount)}
            />
            <Line label={t("office.reports.subtotal")} value={m(report.sales.subtotal)} />
            <Line label={t("office.reports.serviceCharge")} value={m(report.sales.serviceCharge)} />
            {report.sales.taxes.map((tax) => (
              <Line
                key={`${tax.code}-${tax.rateBasisPoints}`}
                label={`${tax.code} ${percent(tax.rateBasisPoints)}`}
                value={m(tax.tax)}
              />
            ))}
            <Line label={t("office.reports.total")} value={m(report.sales.total)} strong />
            <Line label={t("office.reports.rounding")} value={m(report.rounding)} />
            <Line
              label={t("office.reports.voids", { count: report.voids.count })}
              value={m(report.voids.amount)}
            />
          </dl>
        </Card>
        <Card title={t("office.reports.byTender")}>
          <dl className="divide-y divide-border-soft text-sm">
            {report.tenders.map((row) => (
              <Line
                key={`${row.method}-${row.tender?.id ?? ""}`}
                label={`${row.tender?.name ?? t(`office.method.${row.method}`)} (${row.count})`}
                value={m(row.amount)}
              />
            ))}
            <Line label={t("office.reports.collected")} value={m(report.collected)} strong />
            {report.refunds.map((row) => (
              <Line
                key={`r-${row.method}`}
                label={`${t("office.reports.refunds")}: ${t(`office.method.${row.method}`)}`}
                value={m(row.amount)}
              />
            ))}
          </dl>
        </Card>
        <Card title={t("office.shifts.cash")}>
          <dl className="divide-y divide-border-soft text-sm">
            <Line label={t("office.shifts.float")} value={m(report.cash.openingFloat)} />
            <Line label={t("office.shifts.cashSales")} value={m(report.cash.sales)} />
            <Line label={t("office.shifts.cashRefunds")} value={m(report.cash.refunds)} />
            <Line label={t("office.shifts.paidIn")} value={m(report.cash.paidIn)} />
            <Line label={t("office.shifts.paidOut")} value={m(report.cash.paidOut)} />
            <Line label={t("office.shifts.expected")} value={m(report.cash.expected)} strong />
            {report.cash.counted !== undefined && (
              <Line label={t("office.shifts.counted")} value={m(report.cash.counted)} />
            )}
            {report.cash.variance !== undefined && (
              <Line label={t("office.shifts.variance")} value={m(report.cash.variance)} strong />
            )}
          </dl>
        </Card>
      </div>
    </Page>
  );
}

function Line({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={`flex justify-between gap-4 py-2 ${strong ? "font-semibold" : ""}`}>
      <dt className="text-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
