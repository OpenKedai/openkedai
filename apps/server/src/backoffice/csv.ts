import {
  type CountryPack,
  formatDecimal,
  formatMeasure,
  localDate,
  type Money,
  negate,
  type Order,
  orderBill,
  type Period,
  sum,
  ZERO,
} from "@openkedai/core";

export type Names = { staff: Record<string, string>; devices: Record<string, string> };
export type Cell = string | number | boolean | null | undefined;

/** The CSV exports (M7): orders, their lines, and payments with refunds. */
export const EXPORTS = ["orders", "lines", "payments"] as const;
export type ExportKind = (typeof EXPORTS)[number];

export function exportCsv(
  kind: ExportKind,
  orders: readonly Order[],
  period: Period,
  names: Names,
  pack: Pick<CountryPack, "currency">,
): string {
  const money = (amount: Money) => formatDecimal(amount, pack.currency.minorUnits);
  const within = (at: string) => localDate(at) >= period.from && localDate(at) <= period.to;
  const closed = orders
    .filter((order) => order.closed && within(order.closed.at))
    .sort((a, b) => (a.closed?.at ?? "").localeCompare(b.closed?.at ?? ""));

  if (kind === "orders") {
    return csv(
      [
        "receipt_number",
        "closed_at",
        "opened_at",
        "channel",
        "table",
        "device",
        "closed_by",
        "items_total",
        "discount",
        "subtotal",
        "service_charge",
        "tax",
        "total",
        "rounding",
        "paid",
        "refunded",
      ],
      closed.map((order) => {
        const bill = orderBill(order);
        return [
          order.closed?.receiptNumber,
          order.closed?.at,
          order.opened.at,
          order.channel,
          order.tableNumber,
          names.devices[order.opened.deviceId] ?? order.opened.deviceId,
          names.staff[order.closed?.by ?? ""] ?? order.closed?.by,
          money(bill.itemsTotal),
          money(bill.discountTotal),
          money(bill.subtotal),
          money(bill.serviceCharge),
          money(bill.taxTotal),
          money(bill.total),
          money(sum(order.payments.map((payment) => payment.rounding))),
          money(sum(order.payments.map((payment) => payment.amount))),
          money(sum(order.refunds.map((refund) => refund.amount))),
        ];
      }),
    );
  }

  if (kind === "lines") {
    return csv(
      [
        "receipt_number",
        "closed_at",
        "product_id",
        "item",
        "modifiers",
        "quantity",
        // ADR 0039: kg, l or m for a line sold by weight or length (quantity like 0.346).
        "unit",
        "unit_price",
        "amount",
        "discount",
        "net",
        "tax_code",
        "tax",
      ],
      closed.flatMap((order) => {
        const bill = orderBill(order);
        return bill.lines.map((billLine) => {
          const line = order.lines.find((candidate) => candidate.lineId === billLine.id);
          return [
            order.closed?.receiptNumber,
            order.closed?.at,
            line?.productId,
            line?.name,
            line?.modifiers.map((modifier) => modifier.name).join("; "),
            line?.unit ? formatMeasure(line.quantity) : line?.quantity,
            line?.unit ?? "",
            line && money(line.unitPrice),
            money(billLine.amount),
            money(billLine.discount),
            money(billLine.net),
            billLine.taxCode,
            money(billLine.tax),
          ];
        });
      }),
    );
  }

  const rows = orders.flatMap((order) => [
    ...order.payments
      .filter((payment) => within(payment.at))
      .map((payment) => [
        "payment",
        payment.at,
        order.closed?.receiptNumber ?? order.id,
        payment.method,
        payment.tender?.name,
        money(payment.amount),
        money(payment.rounding),
        payment.tendered === undefined ? "" : money(payment.tendered),
        payment.change === undefined ? "" : money(payment.change),
        payment.reference,
        names.staff[payment.by] ?? payment.by,
      ]),
    ...order.refunds
      .filter((refund) => within(refund.at))
      .map((refund) => [
        "refund",
        refund.at,
        order.closed?.receiptNumber ?? order.id,
        refund.method,
        refund.reason,
        money(negate(refund.amount)),
        money(ZERO),
        "",
        "",
        "",
        names.staff[refund.by] ?? refund.by,
      ]),
  ]);
  rows.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  return csv(
    [
      "type",
      "at",
      "receipt_number",
      "method",
      "tender_or_reason",
      "amount",
      "rounding",
      "tendered",
      "change",
      "reference",
      "staff",
    ],
    rows,
  );
}

/** Rows as CSV text, with a header row and CRLF line ends. */
export function csv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return `${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/**
 * Quotes a cell when needed, and keeps text starting with = + - @ from being
 * read as a formula by spreadsheets. Money and counts are written as numbers.
 */
function cell(value: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return String(value);
  const isNumber = /^-?\d+(\.\d+)?$/.test(value);
  const safe = !isNumber && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
