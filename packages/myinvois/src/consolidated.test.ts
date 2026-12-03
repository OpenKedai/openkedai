import {
  type BusinessProfile,
  type ConsolidatedDay,
  consolidate,
  type OrderEvent,
  replayOrder,
  sen,
} from "@openkedai/core";
import { describe, expect, it } from "vitest";
import samples from "../fixtures/ubl-paths.json";
import { consolidatedInvoice, documentsOf } from "./consolidated";

const profile: BusinessProfile = {
  legalName: "Kedai Kopi Aminah Sdn. Bhd.",
  tin: "C12345678900",
  idType: "BRN",
  idNumber: "202001234567",
  activityCode: "56302",
  activity: "Coffee shops",
  email: "",
  address: {
    lines: ["12 Jalan Bunga Raya", "Taman Melati"],
    city: "Kuala Lumpur",
    postcode: "50250",
    state: "14",
    country: "MYS",
  },
  taxTypes: {},
};

const day = (date: string, series = "KL1-T1"): ConsolidatedDay => ({
  series,
  date,
  receipts: { first: `${series}-0001`, last: `${series}-0153`, count: 153 },
  taxes: [
    { code: "NT", kind: "not_taxable", rateBasisPoints: 0, amount: sen(500), tax: sen(0) },
    { code: "SR6", kind: "standard", rateBasisPoints: 600, amount: sen(161000), tax: sen(9660) },
    { code: "ZR", kind: "zero", rateBasisPoints: 0, amount: sen(1200), tax: sen(0) },
  ],
  serviceCharge: sen(16100),
  rounding: sen(-3),
});

const input = {
  id: "KL1-CON-202610-1",
  issuedAt: new Date("2026-11-03T01:30:05.123Z"),
  period: { from: "2026-10-01", to: "2026-10-31" },
  days: [day("2026-10-01"), day("2026-10-02")],
  supplier: { profile, phone: "03-1234 5678", sstNumber: "W10-1808-32000123" },
};

type Node = { [key: string]: Node[] } & { _?: unknown };
const first = (node: Node, ...path: string[]): Node =>
  path.reduce((at, key) => (at[key] as Node[])[0] as Node, node);
const text = (node: Node, ...path: string[]) => first(node, ...path)._;

function paths(value: unknown, prefix = "", into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) paths(item, prefix, into);
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const path = prefix ? `${prefix}/${key}` : key;
      into.add(path);
      paths(child, path, into);
    }
  }
  return into;
}

describe("consolidatedInvoice", () => {
  const document = consolidatedInvoice(input) as { Invoice: Node[] };
  const invoice = document.Invoice[0] as Node;

  it("uses only fields LHDN's own samples use", () => {
    const known = new Set(samples.paths);
    const unknown = [...paths(document)].filter(
      (path) => !path.startsWith("_") && !known.has(path),
    );
    expect(unknown).toEqual([]);
  });

  it("is dated now in UTC, for the month, and names the supplier and the general public", () => {
    expect(text(invoice, "IssueDate")).toBe("2026-11-03");
    expect(text(invoice, "IssueTime")).toBe("01:30:05Z");
    expect(first(invoice, "InvoiceTypeCode")).toEqual({ _: "01", listVersionID: "1.0" });
    expect(text(invoice, "InvoicePeriod", "StartDate")).toBe("2026-10-01");
    expect(text(invoice, "InvoicePeriod", "EndDate")).toBe("2026-10-31");

    const supplier = first(invoice, "AccountingSupplierParty", "Party");
    expect(first(supplier, "IndustryClassificationCode")).toEqual({
      _: "56302",
      name: "Coffee shops",
    });
    expect((supplier.PartyIdentification as Node[]).map((id) => first(id, "ID"))).toEqual([
      { _: "C12345678900", schemeID: "TIN" },
      { _: "202001234567", schemeID: "BRN" },
      { _: "W10-1808-32000123", schemeID: "SST" },
      { _: "NA", schemeID: "TTX" },
    ]);
    expect(text(supplier, "Contact", "Telephone")).toBe("+60312345678");
    expect(first(supplier, "Contact").ElectronicMail).toBeUndefined();
    expect(text(supplier, "PostalAddress", "CountrySubentityCode")).toBe("14");

    const buyer = first(invoice, "AccountingCustomerParty", "Party");
    expect(text(buyer, "PartyLegalEntity", "RegistrationName")).toBe("General Public");
    expect(first(buyer, "PartyIdentification", "ID")).toEqual({
      _: "EI00000000010",
      schemeID: "TIN",
    });
  });

  it("has a line per day and tax code, quoting the receipts", () => {
    const lines = invoice.InvoiceLine as Node[];
    expect(lines).toHaveLength(6);
    const sr6 = lines[1] as Node;
    expect(text(sr6, "ID")).toBe("2");
    expect(first(sr6, "InvoicedQuantity")).toEqual({ _: 1, unitCode: "C62" });
    expect(first(sr6, "LineExtensionAmount")).toEqual({ _: 1610, currencyID: "MYR" });
    expect(text(sr6, "Item", "Description")).toBe(
      "Receipts KL1-T1-0001 to KL1-T1-0153 (153), 2026-10-01, SR6",
    );
    expect(first(sr6, "Item", "CommodityClassification", "ItemClassificationCode")).toEqual({
      _: "004",
      listID: "CLASS",
    });
    const subtotal = first(sr6, "TaxTotal", "TaxSubtotal");
    expect(text(subtotal, "TaxAmount")).toBe(96.6);
    expect(text(subtotal, "Percent")).toBe(6);
    expect(text(subtotal, "TaxCategory", "ID")).toBe("02");
    const zr = first(lines[2] as Node, "TaxTotal", "TaxSubtotal", "TaxCategory");
    expect(text(zr, "ID")).toBe("E");
    expect(text(zr, "TaxExemptionReason")).toBe("Zero-rated supply");
  });

  it("adds up as MyInvois's mathematical mappings say", () => {
    const totals = first(invoice, "LegalMonetaryTotal");
    const amount = (...path: string[]) => text(totals, ...path) as number;
    // Lines: 2 × (5.00 + 1,610.00 + 12.00); service charge 2 × 161.00; tax 2 × 96.60.
    expect(amount("LineExtensionAmount")).toBe(3254);
    expect(amount("ChargeTotalAmount")).toBe(322);
    expect(amount("TaxExclusiveAmount")).toBe(3576);
    expect(amount("TaxInclusiveAmount")).toBe(3769.2);
    expect(amount("PayableRoundingAmount")).toBe(-0.06);
    expect(amount("PayableAmount")).toBe(3769.14);
    expect(first(invoice, "AllowanceCharge")).toMatchObject({
      ChargeIndicator: [{ _: true }],
      Amount: [{ _: 322 }],
    });
    const tax = first(invoice, "TaxTotal");
    expect(text(tax, "TaxAmount")).toBe(193.2);
    expect(
      (tax.TaxSubtotal as Node[]).map((row) => [
        text(row, "TaxCategory", "ID"),
        text(row, "TaxableAmount"),
        text(row, "TaxAmount"),
      ]),
    ).toEqual([
      ["06", 10, 0],
      ["02", 3220, 193.2],
      ["E", 24, 0],
    ]);
  });

  it("follows the outlet's tax types, and leaves out what is zero", () => {
    const quiet = consolidatedInvoice({
      ...input,
      days: [{ ...day("2026-10-01"), serviceCharge: sen(0), rounding: sen(0) }],
      supplier: {
        ...input.supplier,
        sstNumber: null,
        profile: { ...profile, email: "owner@example.my", taxTypes: { SR6: "01" } },
      },
    }) as { Invoice: Node[] };
    const invoice = quiet.Invoice[0] as Node;
    expect(invoice.AllowanceCharge).toBeUndefined();
    expect(first(invoice, "LegalMonetaryTotal").PayableRoundingAmount).toBeUndefined();
    expect(text(invoice, "InvoiceLine", "TaxTotal", "TaxSubtotal", "TaxCategory", "ID")).toBe("06");
    const lines = invoice.InvoiceLine as Node[];
    expect(text(lines[1] as Node, "TaxTotal", "TaxSubtotal", "TaxCategory", "ID")).toBe("01");
    const supplier = first(invoice, "AccountingSupplierParty", "Party");
    expect(text(supplier, "Contact", "ElectronicMail")).toBe("owner@example.my");
    expect((supplier.PartyIdentification as Node[]).map((id) => text(id, "ID"))[2]).toBe("NA");
  });

  it("stays well under 300 KB at the most lines a document carries", () => {
    const days = Array.from({ length: 50 }, (_, i) =>
      day(`2026-10-${String((i % 31) + 1).padStart(2, "0")}`, `KL1-T${i}`),
    );
    const [chunk] = documentsOf(days);
    expect(chunk).toHaveLength(50);
    const size = JSON.stringify(consolidatedInvoice({ ...input, days: chunk ?? [] })).length;
    expect(size).toBeLessThan(250_000);
  });
});

describe("documentsOf", () => {
  it("splits days so each document stays within its lines, keeping a day whole", () => {
    const days = Array.from({ length: 5 }, (_, i) => day(`2026-10-0${i + 1}`));
    expect(documentsOf(days, 6).map((group) => group.map((d) => d.date))).toEqual([
      ["2026-10-01", "2026-10-02"],
      ["2026-10-03", "2026-10-04"],
      ["2026-10-05"],
    ]);
    expect(documentsOf([])).toEqual([]);
    // A day with more lines than fit still gets a document of its own.
    expect(documentsOf(days.slice(0, 2), 2)).toHaveLength(2);
  });
});

describe("a day with a weighed sale (ADR 0039)", () => {
  it("gives the same quantity-1 C62 line, at the weighed amount", () => {
    const event = (n: number, type: string, payload: unknown) =>
      ({
        id: `e0${n}`,
        type,
        schemaVersion: type === "order.item_added" ? 2 : 1,
        tenantId: "t1",
        outletId: "kl1",
        deviceId: "d1",
        staffId: "s1",
        orderId: "o1",
        deviceSeq: n,
        occurredAt: "2026-12-02T12:00:00+08:00",
        payload,
      }) as OrderEvent;
    const order = replayOrder([
      event(1, "order.opened", {
        channel: "retail",
        pricing: "inclusive",
        serviceChargeBasisPoints: 0,
        serviceChargeBase: "before_tax",
      }),
      // W1's prawns: 0.346 kg at RM12.90/kg is RM4.46.
      event(2, "order.item_added", {
        lineId: "l1",
        productId: "prawns",
        name: "Prawns",
        unitPrice: sen(1290),
        quantity: 346,
        unit: "kg",
        modifiers: [],
        tax: { code: "NT", kind: "not_taxable", rateBasisPoints: 0 },
        serviceCharge: false,
      }),
      event(3, "order.payment_recorded", {
        paymentId: "p1",
        method: "card",
        amount: sen(446),
        rounding: sen(0),
      }),
      event(4, "order.closed", { receiptNumber: "KL1-T1-0001" }),
    ]);
    if (!order) throw new Error("not opened");
    const { days } = consolidate(
      [order],
      { from: "2026-12-01", to: "2026-12-31" },
      { refunds: "net" },
    );
    expect(days[0]?.taxes).toEqual([
      { code: "NT", kind: "not_taxable", rateBasisPoints: 0, amount: 446, tax: 0 },
    ]);
    const weighed = consolidatedInvoice({ ...input, days }) as { Invoice: Node[] };
    const lines = (weighed.Invoice[0] as Node).InvoiceLine as Node[];
    expect(lines).toHaveLength(1);
    expect(first(lines[0] as Node, "InvoicedQuantity")).toEqual({ _: 1, unitCode: "C62" });
    expect(first(lines[0] as Node, "LineExtensionAmount")).toEqual({ _: 4.46, currencyID: "MYR" });
  });
});
