import {
  type CurrencyFormat,
  formatMoney,
  formatQuantity,
  formatRate,
  formatUnitPrice,
  type Receipt,
} from "@openkedai/core";
import type { Translate } from "@openkedai/i18n";
import { EscPos } from "../builder";
import type { PrinterProfile } from "../profile";
import { qrBitmap } from "../qr";
import { displayWidth, twoColumns, wrap } from "../text";
import { printBarcode } from "./codes";
import { amount, dateTime } from "./format";

export type LayoutOptions = {
  profile: PrinterProfile;
  t: Translate;
  currency: CurrencyFormat;
};

/** The customer receipt, as one print job. */
export function receiptJob(receipt: Receipt, { profile, t, currency }: LayoutOptions): Uint8Array {
  const width = profile.columns;
  const money = (value: Receipt["total"]) => amount(value, currency);
  const p = start(profile);
  const rule = () => p.line("-".repeat(width));
  const row = (left: string, right: string) => {
    for (const line of twoColumns(left, right, width)) p.line(line);
  };

  // Header: outlet name large, then the details customers and auditors need.
  p.align("center").bold(true).size(2, 2);
  for (const line of wrap(receipt.outletName, Math.floor(width / 2))) p.line(line);
  p.size(1, 1).bold(false);
  for (const text of [receipt.outletAddress, receipt.outletPhone, receipt.header]) {
    for (const line of text ? wrap(text, width) : []) p.line(line);
  }
  if (receipt.taxRegistrationNumber) {
    for (const line of wrap(t("receipt.sst", { number: receipt.taxRegistrationNumber }), width))
      p.line(line);
  }
  if (receipt.bill) p.bold(true).size(2, 2).line(t("receipt.bill")).size(1, 1).bold(false);
  p.align("left");
  rule();
  const issued = dateTime(receipt.issuedAt);
  const number = receipt.receiptNumber
    ? t("receipt.number", { number: receipt.receiptNumber })
    : "";
  if (number && displayWidth(number) + 1 + displayWidth(issued) <= width) row(number, issued);
  else {
    if (number) p.line(number);
    p.line(issued);
  }
  // Labels in two languages can be longer than a line (ADR 0021): wrap them.
  if (receipt.staffName) {
    for (const line of wrap(t("receipt.staff", { name: receipt.staffName }), width)) p.line(line);
  }
  // A retail sale has no table, and "Retail" tells the customer nothing (ADR 0038).
  const channel = receipt.tableNumber
    ? `${t(`channel.${receipt.channel}`)} - ${t("receipt.table", { number: receipt.tableNumber })}`
    : receipt.channel === "retail"
      ? ""
      : t(`channel.${receipt.channel}`);
  for (const line of channel ? wrap(channel, width) : []) p.line(line);
  const { part } = receipt;
  if (part) {
    const label =
      part.seat === undefined
        ? t("receipt.part", { number: part.number, count: part.count })
        : t("receipt.seatPart", { seat: part.seat, number: part.number, count: part.count });
    p.bold(true);
    for (const line of wrap(label, width)) p.line(line);
    p.bold(false);
  }
  for (const field of receipt.fields ?? []) {
    for (const line of wrap(`${field.label}: ${field.value}`, width)) p.line(line);
  }
  rule();

  for (const line of receipt.lines) {
    const portion = line.portion ? ` (${line.portion.units}/${line.portion.of})` : "";
    if (line.unit && line.unitPrice !== undefined) {
      // Sold by weight or length (ADR 0039): the name, then `0.346 kg x RM12.90/kg` under it.
      row(`${line.name}${portion}`, money(line.amount));
      const measure = `${formatQuantity(line.quantity, line.unit)} x ${formatUnitPrice(line.unitPrice, line.unit, currency)}`;
      for (const wrapped of wrap(measure, width - 2)) p.line(`  ${wrapped}`);
    } else row(`${line.quantity} x ${line.name}${portion}`, money(line.amount));
    for (const text of [...line.modifiers, ...(line.note ? [`"${line.note}"`] : [])]) {
      for (const wrapped of wrap(text, width - 4)) p.line(`    ${wrapped}`);
    }
  }
  rule();

  // An equal or amount part lists the whole bill above, then its own share below.
  if (part && part.by !== "items") {
    row(t("receipt.billTotal"), money(part.billTotal));
    rule();
  }
  row(t("cart.subtotal"), money(receipt.subtotal));
  if (receipt.discountTotal > 0) row(t("cart.discount"), `-${money(receipt.discountTotal)}`);
  if (receipt.serviceCharge.amount > 0) {
    row(
      t("cart.serviceCharge", { rate: formatRate(receipt.serviceCharge.rateBasisPoints) }),
      money(receipt.serviceCharge.amount),
    );
  }
  if (!receipt.pricesIncludeTax) {
    for (const tax of receipt.taxes.filter((entry) => entry.tax > 0)) {
      row(t("cart.tax", { code: tax.code, rate: formatRate(tax.rateBasisPoints) }), money(tax.tax));
    }
  }
  p.bold(true).size(1, 2);
  row(t("cart.total"), formatMoney(receipt.total, currency));
  p.size(1, 1).bold(false);
  if (receipt.rounding !== 0) row(t("receipt.rounding"), money(receipt.rounding));
  for (const tender of receipt.tenders) {
    row(tender.name ?? t(`payment.${tender.method}`), money(tender.tendered ?? tender.amount));
    for (const detail of tenderDetails(tender, t)) p.line(`  ${detail}`);
  }
  if (receipt.change > 0) row(t("receipt.change"), money(receipt.change));
  if (receipt.bill) {
    p.bold(true);
    row(t("receipt.balance"), formatMoney(receipt.bill.balance, currency));
    p.bold(false);
  }

  if (receipt.taxes.length > 0) {
    rule();
    p.line(t("receipt.taxSummary"));
    for (const tax of receipt.taxes) {
      row(
        t("receipt.taxLine", {
          code: tax.code,
          rate: formatRate(tax.rateBasisPoints),
          amount: money(tax.taxableAmount),
        }),
        money(tax.tax),
      );
    }
  }
  rule();

  p.align("center");
  // The receipt code (ADR 0042), with the number in words under it; bills have neither.
  if (receipt.receiptCode && printBarcode(p, receipt.receiptCode, profile, 64)) {
    p.line(receipt.receiptNumber ?? "");
  }
  if (receipt.bill) p.bold(true).line(t("receipt.notReceipt")).bold(false);
  if (receipt.eInvoiceQr) printQr(p, receipt.eInvoiceQr, profile);
  for (const line of wrap(receipt.footer || t("receipt.thanks"), width)) p.line(line);
  // Plugin blocks (ADR 0018) come after the shop's own footer.
  for (const block of receipt.blocks ?? []) {
    p.line("");
    for (const line of block.text ? wrap(block.text, width) : []) p.line(line);
    if (block.qr) printQr(p, block.qr, profile);
  }
  // A bill is printed before paying: the drawer stays shut.
  const cash = !receipt.bill && receipt.tenders.some((tender) => tender.method === "cash");
  return finish(p, profile, profile.openDrawer && cash);
}

/** A QR code the way this printer prints them best (or not at all). */
export function printQr(p: EscPos, data: string, profile: PrinterProfile): void {
  if (profile.qr === "native") p.qr(data).line();
  else if (profile.qr === "image")
    p.image(qrBitmap(data, profile.dots, profile.paperWidth === 58 ? 4 : 6));
}

/** A job begins by resetting the printer and choosing its code page. */
export function start(profile: PrinterProfile): EscPos {
  const p = new EscPos({
    chinese: profile.chinese,
    dots: profile.dots,
    columns: profile.columns,
  })
    .init()
    .singleByte();
  return profile.codePage === null ? p : p.codePage(profile.codePage);
}

/** A job ends by feeding past the cutter, cutting, and optionally opening the drawer. */
export function finish(p: EscPos, profile: PrinterProfile, openDrawer = false): Uint8Array {
  p.align("left").feed(profile.feedBeforeCut);
  if (profile.cut !== "none") p.cut(profile.cut);
  if (openDrawer) p.openDrawer();
  return p.bytes();
}

/** A payment's approval code, reference and card, each on its own short line (M12). */
function tenderDetails(tender: Receipt["tenders"][number], t: Translate): string[] {
  const card = tender.cardBrand?.toUpperCase() ?? t("receipt.cardNoBrand");
  return [
    ...(tender.authCode ? [t("receipt.approval", { code: tender.authCode })] : []),
    ...(tender.reference ? [t("receipt.reference", { reference: tender.reference })] : []),
    ...(tender.last4 ? [t("receipt.card", { card, last4: tender.last4 })] : []),
  ];
}
