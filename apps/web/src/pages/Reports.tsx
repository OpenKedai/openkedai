import { negate, type SalesReport } from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { get } from "../lib/api";
import { type Currency, money, percent } from "../lib/format";
import { t, taxName } from "../lib/i18n";
import { quantityText } from "../lib/measure";
import { Card, Cell, ErrorNotice, Loading, Page, Table } from "../ui/layout";
import { type Period, PeriodPicker, presets } from "../ui/PeriodPicker";
import { StaffSalesCard } from "./reports/StaffSalesCard";

/** Daily sales, by item, by payment, SST per code, by staff (ADR 0034), and CSV exports. */
export function Reports() {
  const choices = presets();
  const [period, setPeriod] = useState<Period>((choices[0] as (typeof choices)[number]).period);
  const query = useQuery({
    queryKey: ["reports", "sales", period],
    queryFn: () =>
      get<{ report: SalesReport; currency: Currency }>(
        `/api/admin/reports/sales?from=${period.from}&to=${period.to}`,
      ),
    placeholderData: keepPreviousData,
    enabled: period.from <= period.to,
  });

  return (
    <Page title={t("office.reports.title")}>
      <Card>
        <PeriodPicker period={period} onChange={setPeriod} />
        <p className="mt-3 text-xs text-quiet">{t("office.reports.dateNote")}</p>
      </Card>
      <ErrorNotice error={query.error} />
      {query.data ? (
        <ReportBody report={query.data.report} currency={query.data.currency} period={period} />
      ) : (
        query.isLoading && <Loading />
      )}
    </Page>
  );
}

function ReportBody({
  report,
  currency,
  period,
}: {
  report: SalesReport;
  currency: Currency;
  period: Period;
}) {
  const m = (amount: number) => money(amount, currency);
  const taxNames = new Map(malaysia.taxCodes.map((code) => [code.code, taxName(code)]));
  const { sales } = report;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("office.reports.sales")} value={m(sales.total)} />
        <Stat label={t("office.reports.orders")} value={String(sales.orders)} />
        <Stat label={t("office.reports.average")} value={m(report.averageOrder)} />
        <Stat label={t("office.reports.collected")} value={m(report.collected)} />
      </div>
      {sales.orders === 0 && report.refunded === 0 ? (
        <Card>
          <p className="text-sm text-quiet">{t("office.reports.empty")}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card title={t("office.reports.netSales")}>
            <dl className="divide-y divide-border-soft text-sm">
              <Row label={t("office.reports.itemsTotal")} value={m(sales.itemsTotal)} />
              <Row
                label={t("office.reports.discounts", { count: report.discounts.count })}
                value={m(negate(sales.discountTotal))}
              />
              <Row label={t("office.reports.subtotal")} value={m(sales.subtotal)} />
              <Row label={t("office.reports.serviceCharge")} value={m(sales.serviceCharge)} />
              <Row label={t("office.reports.tax")} value={m(sales.taxTotal)} />
              <Row label={t("office.reports.total")} value={m(sales.total)} strong />
              <Row label={t("office.reports.rounding")} value={m(report.rounding)} />
              <Row label={t("office.reports.refunds")} value={m(negate(report.refunded))} />
              <Row
                label={t("office.reports.voids", { count: report.voids.count })}
                value={m(report.voids.amount)}
              />
            </dl>
          </Card>
          <Card title={t("office.reports.byTender")}>
            <Table
              head={[
                t("office.reports.method"),
                { label: t("office.reports.count"), numeric: true },
                { label: t("office.reports.amount"), numeric: true },
              ]}
            >
              {report.tenders.map((row) => (
                <tr key={`${row.method}-${row.tender?.id ?? ""}`}>
                  <Cell>{row.tender?.name ?? t(`office.method.${row.method}`)}</Cell>
                  <Cell numeric>{row.count}</Cell>
                  <Cell numeric>{m(row.amount)}</Cell>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title={t("office.reports.bySst")}>
            <Table
              head={[
                t("office.reports.code"),
                { label: t("office.reports.rate"), numeric: true },
                { label: t("office.reports.taxable"), numeric: true },
                { label: t("office.reports.tax"), numeric: true },
              ]}
            >
              {sales.taxes.map((row) => (
                <tr key={`${row.code}-${row.rateBasisPoints}`}>
                  <Cell>
                    {row.code}
                    {taxNames.has(row.code) && (
                      <span className="text-quiet"> · {taxNames.get(row.code)}</span>
                    )}
                  </Cell>
                  <Cell numeric>{percent(row.rateBasisPoints)}</Cell>
                  <Cell numeric>{m(row.taxableAmount)}</Cell>
                  <Cell numeric>{m(row.tax)}</Cell>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title={t("office.reports.byChannel")}>
            <Table
              head={[
                t("office.reports.channel"),
                { label: t("office.reports.orders"), numeric: true },
                { label: t("office.reports.amount"), numeric: true },
              ]}
            >
              {/* Only the order types the shop used (a shop sells retail only, a café never). */}
              {report.channels
                .filter((row) => row.orders > 0)
                .map((row) => (
                  <tr key={row.channel}>
                    <Cell>{t(`office.channel.${row.channel}`)}</Cell>
                    <Cell numeric>{row.orders}</Cell>
                    <Cell numeric>{m(row.total)}</Cell>
                  </tr>
                ))}
            </Table>
          </Card>
          {report.days.length > 1 && (
            <Card title={t("office.reports.byDay")} className="lg:col-span-2">
              <Table
                head={[
                  t("office.reports.date"),
                  { label: t("office.reports.orders"), numeric: true },
                  { label: t("office.reports.serviceCharge"), numeric: true },
                  { label: t("office.reports.tax"), numeric: true },
                  { label: t("office.reports.total"), numeric: true },
                ]}
              >
                {report.days.map((row) => (
                  <tr key={row.date}>
                    <Cell>{row.date}</Cell>
                    <Cell numeric>{row.orders}</Cell>
                    <Cell numeric>{m(row.serviceCharge)}</Cell>
                    <Cell numeric>{m(row.taxTotal)}</Cell>
                    <Cell numeric>{m(row.total)}</Cell>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
          <StaffSalesCard period={period} />
          <Card title={t("office.reports.byItem")} className="lg:col-span-2">
            <Table
              head={[
                t("office.reports.item"),
                { label: t("office.reports.quantity"), numeric: true },
                { label: t("office.reports.discount"), numeric: true },
                { label: t("office.reports.net"), numeric: true },
              ]}
            >
              {report.items.map((row) => (
                <tr key={`${row.productId}-${row.name}-${row.unit ?? ""}`}>
                  <Cell>{row.name}</Cell>
                  <Cell numeric className="whitespace-nowrap">
                    {quantityText(row.quantity, row.unit)}
                  </Cell>
                  <Cell numeric>{m(row.discount)}</Cell>
                  <Cell numeric>{m(row.net)}</Cell>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      )}
      <Card title={t("office.reports.export")}>
        <div className="flex flex-wrap gap-2">
          {(["orders", "lines", "payments"] as const).map((kind) => (
            <a
              key={kind}
              download
              href={`/api/admin/export/${kind}.csv?from=${period.from}&to=${period.to}`}
              className="inline-flex min-h-10 items-center rounded-lg bg-raised px-4 text-sm font-medium ring-1 ring-control hover:bg-hover"
            >
              {t(`office.reports.export.${kind}`)}
            </a>
          ))}
          <a
            download
            href={`/api/admin/export/staff-sales.csv?from=${period.from}&to=${period.to}`}
            className="inline-flex min-h-10 items-center rounded-lg bg-raised px-4 text-sm font-medium ring-1 ring-control hover:bg-hover"
          >
            {t("office.reports.export.staff")}
          </a>
        </div>
      </Card>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-raised p-4 shadow-sm ring-1 ring-border">
      <p className="text-xs font-medium uppercase tracking-wide text-quiet">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{value}</p>
    </div>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-2 ${strong ? "font-semibold" : ""}`}>
      <dt className="text-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
