import {
  add,
  type ConsolidatedDay,
  consolidatedTotals,
  type Money,
  type Period,
  ZERO,
} from "@openkedai/core";
import { myInvois, taxTypeFor } from "@openkedai/country-my";
import {
  buyerParty,
  charges,
  GENERAL_PUBLIC,
  type InvoiceLine,
  invoiceLine,
  legalMonetaryTotal,
  type Supplier,
  supplierParty,
  type TaxCategory,
  taxTotal,
  value,
} from "./ubl";

export type ConsolidatedInvoiceInput = {
  /** The e-invoice's own number (at most 50 characters), e.g. `KL1-CON-202610-1`. */
  id: string;
  /** When it is submitted: MyInvois takes only the current time. */
  issuedAt: Date;
  period: Period;
  /** From core's `consolidate`: the amounts are used as they are. */
  days: readonly ConsolidatedDay[];
  supplier: Supplier;
};

/** MyInvois takes at most 300 KB per document; a line is under 1.5 KB. */
export const MAX_LINES_PER_DOCUMENT = 150;

/** Days in groups whose lines (one per tax code) fit one document each. */
export function documentsOf(
  days: readonly ConsolidatedDay[],
  maxLines = MAX_LINES_PER_DOCUMENT,
): ConsolidatedDay[][] {
  const documents: ConsolidatedDay[][] = [];
  let current: ConsolidatedDay[] = [];
  let lines = 0;
  for (const day of days) {
    const count = Math.max(day.taxes.length, 1);
    if (current.length > 0 && lines + count > maxLines) {
      documents.push(current);
      current = [];
      lines = 0;
    }
    current.push(day);
    lines += count;
  }
  if (current.length > 0) documents.push(current);
  return documents;
}

/**
 * A consolidated e-invoice (Specific Guideline §3.6) in MyInvois's JSON (UBL 2.1, version 1.0,
 * unsigned), shaped like LHDN's `1.0-Invoice-Consolidated-Sample.json`:
 * - the buyer is the general public (`EI00000000010`);
 * - one line per receipt series, day and tax code, quoting the receipts, classification `004`;
 * - the untaxed service charge as an invoice-level charge, and cash rounding as
 *   `PayableRoundingAmount`.
 */
export function consolidatedInvoice(input: ConsolidatedInvoiceInput): object {
  const { profile } = input.supplier;
  const totals = consolidatedTotals(input.days);
  const taxOf = (code: string): TaxCategory => taxTypeFor(code, profile.taxTypes) ?? { type: "06" };

  const lines: InvoiceLine[] = input.days.flatMap((day) =>
    day.taxes.map((row) => ({
      description:
        `Receipts ${day.receipts.first} to ${day.receipts.last} (${day.receipts.count}), ` +
        `${day.date}, ${row.code}`,
      classification: myInvois.classification.consolidated,
      quantity: 1,
      unitCode: myInvois.defaultUnit,
      unitPrice: row.amount,
      amount: row.amount,
      tax: {
        category: taxOf(row.code),
        taxable: row.amount,
        amount: row.tax,
        rateBasisPoints: row.rateBasisPoints,
      },
    })),
  );

  // The invoice's tax, by tax type. Exemption reasons are on the lines, as in LHDN's samples.
  const byType = new Map<string, { taxable: Money; amount: Money }>();
  for (const row of totals.taxes) {
    const { type } = taxOf(row.code);
    const so = byType.get(type) ?? { taxable: ZERO, amount: ZERO };
    byType.set(type, { taxable: add(so.taxable, row.amount), amount: add(so.amount, row.tax) });
  }

  const issued = input.issuedAt.toISOString();
  return {
    _D: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
    _A: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
    _B: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    Invoice: [
      {
        ID: value(input.id),
        IssueDate: value(issued.slice(0, 10)),
        IssueTime: value(`${issued.slice(11, 19)}Z`),
        InvoiceTypeCode: [{ _: "01", listVersionID: "1.0" }],
        DocumentCurrencyCode: value("MYR"),
        TaxCurrencyCode: value("MYR"),
        InvoicePeriod: [
          {
            StartDate: value(input.period.from),
            EndDate: value(input.period.to),
            Description: value("Monthly"),
          },
        ],
        AccountingSupplierParty: [{ Party: [supplierParty(input.supplier)] }],
        AccountingCustomerParty: [{ Party: [buyerParty(GENERAL_PUBLIC)] }],
        ...(totals.serviceCharge !== 0 && {
          AllowanceCharge: charges([{ reason: "Service charge", amount: totals.serviceCharge }]),
        }),
        TaxTotal: taxTotal({
          amount: totals.taxTotal,
          subtotals: [...byType].map(([type, row]) => ({
            category: { type },
            taxable: row.taxable,
            amount: row.amount,
          })),
        }),
        LegalMonetaryTotal: legalMonetaryTotal({
          lines: totals.net,
          taxExclusive: add(totals.net, totals.serviceCharge),
          taxInclusive: totals.total,
          charges: totals.serviceCharge,
          rounding: totals.rounding,
          payable: totals.payable,
        }),
        InvoiceLine: lines.map(invoiceLine),
      },
    ],
  };
}
