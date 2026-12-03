import { type CurrencyFormat, formatMoney, formatRate, type ShiftReport } from "@openkedai/core";
import type { Translate } from "@openkedai/i18n";
import type { PrinterProfile } from "../profile";
import { displayWidth, twoColumns, wrap } from "../text";
import { amount, dateTime } from "./format";
import { finish, start } from "./receipt";

/** One line of a shift report, shared by the printed report and the screen. */
export type ReportRow =
  | { kind: "title"; text: string }
  | { kind: "text"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "row"; left: string; right: string; strong?: boolean }
  | { kind: "rule" };

export type ShiftReportContext = {
  t: Translate;
  currency: CurrencyFormat;
  outletName: string;
  deviceName: string;
  staffNames: ReadonlyMap<string, string>;
  /** When an X-report was made; Z-reports show when the shift closed instead. */
  printedAt?: string;
  /** Blind close: an X-report leaves out the expected cash, so the count stays honest. */
  hideExpected?: boolean;
};

/** The report's contents in print order, with amounts formatted. */
export function shiftReportRows(report: ShiftReport, context: ShiftReportContext): ReportRow[] {
  const { t, currency, staffNames } = context;
  const money = (value: ShiftReport["collected"]) => amount(value, currency);
  const minus = (value: ShiftReport["collected"]) =>
    value > 0 ? `-${money(value)}` : money(value);
  const who = (stamp: { at: string; by: string }) =>
    [dateTime(stamp.at), staffNames.get(stamp.by)].filter(Boolean).join("  ");
  const row = (left: string, right: string, strong = false): ReportRow => ({
    kind: "row",
    left,
    right,
    ...(strong && { strong }),
  });
  const { sales, cash } = report;

  const rows: ReportRow[] = [
    { kind: "title", text: t(`report.title.${report.kind}`) },
    { kind: "text", text: context.outletName },
    row(
      t("report.device", { name: context.deviceName }),
      t("report.shift", { number: report.number }),
    ),
    { kind: "rule" },
    row(t("report.opened"), who(report.opened)),
  ];
  if (report.closed) rows.push(row(t("report.closed"), who(report.closed)));
  else if (context.printedAt) rows.push(row(t("report.printed"), dateTime(context.printedAt)));

  rows.push(
    { kind: "rule" },
    { kind: "heading", text: t("report.sales") },
    row(t("report.orders"), String(sales.orders)),
    row(t("report.gross"), money(sales.itemsTotal)),
    row(t("report.discounts", { count: report.discounts.count }), minus(sales.discountTotal)),
    row(t("report.net"), money(sales.subtotal)),
    row(t("report.serviceCharge"), money(sales.serviceCharge)),
    ...sales.taxes.map((tax) =>
      row(
        t("report.taxLine", {
          code: tax.code,
          rate: formatRate(tax.rateBasisPoints),
          amount: money(tax.taxableAmount),
        }),
        money(tax.tax),
      ),
    ),
    row(t("report.total"), formatMoney(sales.total, currency), true),
    row(t("report.rounding"), money(report.rounding)),
    { kind: "rule" },
    { kind: "heading", text: t("report.payments") },
    ...report.tenders.map((tender) =>
      row(
        t("report.tender", {
          method: tender.tender?.name ?? t(`payment.${tender.method}`),
          count: tender.count,
        }),
        money(tender.amount),
      ),
    ),
    row(t("report.collected"), formatMoney(report.collected, currency), true),
  );
  if (report.refunds.length > 0) {
    rows.push(
      { kind: "heading", text: t("report.refunds") },
      ...report.refunds.map((refund) =>
        row(
          t("report.tender", { method: t(`payment.${refund.method}`), count: refund.count }),
          minus(refund.amount),
        ),
      ),
      row(t("report.refunded"), minus(report.refunded), true),
    );
  }
  rows.push(
    { kind: "rule" },
    row(t("report.voids", { count: report.voids.count }), money(report.voids.amount)),
  );
  if (report.kind === "X" && report.openOrders > 0) {
    rows.push(row(t("report.openOrders"), String(report.openOrders)));
  }

  rows.push(
    { kind: "rule" },
    { kind: "heading", text: t("report.cash") },
    row(t("report.float"), money(cash.openingFloat)),
    row(t("report.cashSales"), money(cash.sales)),
  );
  if (cash.refunds > 0) rows.push(row(t("report.cashRefunds"), minus(cash.refunds)));
  rows.push(
    row(t("report.cashIn"), money(cash.paidIn)),
    row(t("report.cashOut"), minus(cash.paidOut)),
  );
  if (report.kind === "Z" || !context.hideExpected) {
    rows.push(row(t("report.expected"), money(cash.expected), true));
  }
  if (cash.counted !== undefined && cash.variance !== undefined) {
    rows.push(
      row(t("report.counted"), money(cash.counted)),
      row(t("report.variance"), money(cash.variance), true),
    );
  }
  return rows;
}

/** The printed X- or Z-report, ending with a line to sign. */
export function shiftReportJob(
  report: ShiftReport,
  context: ShiftReportContext & { profile: PrinterProfile },
): Uint8Array {
  const { profile, t } = context;
  const width = profile.columns;
  const p = start(profile);
  for (const row of shiftReportRows(report, context)) {
    switch (row.kind) {
      case "title":
        p.align("center").bold(true).size(2, 2);
        for (const line of wrap(row.text, Math.floor(width / 2))) p.line(line);
        p.size(1, 1).bold(false).align("left");
        break;
      case "text":
        p.align("center");
        for (const line of wrap(row.text, width)) p.line(line);
        p.align("left");
        break;
      case "heading":
        p.bold(true).line(row.text).bold(false);
        break;
      case "row":
        if (row.strong) p.bold(true);
        for (const line of twoColumns(row.left, row.right, width)) p.line(line);
        if (row.strong) p.bold(false);
        break;
      case "rule":
        p.line("-".repeat(width));
        break;
    }
  }
  if (report.kind === "Z") {
    const label = `${t("report.signature")}: `;
    p.feed(2).line(`${label}${"_".repeat(Math.max(width - displayWidth(label), 8))}`);
  }
  return finish(p, profile);
}
