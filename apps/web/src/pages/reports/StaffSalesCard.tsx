import type { StaffSales } from "@openkedai/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { get } from "../../lib/api";
import { type Currency, money } from "../../lib/format";
import { t } from "../../lib/i18n";
import { Card, Cell, ErrorNotice, Table } from "../../ui/layout";
import type { Period } from "../../ui/PeriodPicker";

type Answer = {
  staff: StaffSales[];
  names: { staff: Record<string, string> };
  currency: Currency;
};

/**
 * Sales by staff member (ADR 0034): each line counts for whoever sold it, net of discounts and
 * refunds, for commission. Hidden when nobody sold anything in the period.
 */
export function StaffSalesCard({ period }: { period: Period }) {
  const query = useQuery({
    queryKey: ["reports", "staff-sales", period],
    queryFn: () =>
      get<Answer>(`/api/admin/reports/staff-sales?from=${period.from}&to=${period.to}`),
    placeholderData: keepPreviousData,
    enabled: period.from <= period.to,
  });
  if (query.error) return <ErrorNotice error={query.error} />;
  const answer = query.data;
  if (!answer || answer.staff.length === 0) return null;
  const m = (amount: number) => money(amount, answer.currency);
  return (
    <Card title={t("office.reports.byStaff")} className="lg:col-span-2">
      <Table
        head={[
          t("office.reports.staff"),
          { label: t("office.reports.orders"), numeric: true },
          { label: t("office.reports.quantity"), numeric: true },
          { label: t("office.reports.discount"), numeric: true },
          { label: t("office.reports.refunded"), numeric: true },
          { label: t("office.reports.staffSales"), numeric: true },
          { label: t("office.reports.salesExTax"), numeric: true },
        ]}
      >
        {answer.staff.map((row) => (
          <tr key={row.staffId}>
            <Cell>{answer.names.staff[row.staffId] ?? row.staffId}</Cell>
            <Cell numeric>{row.orders}</Cell>
            <Cell numeric>{row.quantity}</Cell>
            <Cell numeric>{m(row.discount)}</Cell>
            <Cell numeric>{m(row.refunded)}</Cell>
            <Cell numeric>{m(row.sales)}</Cell>
            <Cell numeric>{m(row.salesExTax)}</Cell>
          </tr>
        ))}
      </Table>
      <p className="mt-3 text-xs text-quiet">{t("office.reports.staffNote")}</p>
    </Card>
  );
}
