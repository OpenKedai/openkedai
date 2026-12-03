import {
  type BusinessAddress,
  type BusinessProfile,
  formatDecimal,
  type Money,
} from "@openkedai/core";
import { msicActivity, myInvois, myInvoisPhone } from "@openkedai/country-my";

/**
 * The parts of a MyInvois document (UBL 2.1 in MyInvois's JSON, version 1.0, unsigned), shaped
 * like LHDN's samples. The consolidated e-invoice is built from them; an individual e-invoice
 * or a credit note would be too. They only lay out amounts: every amount is worked out by
 * `@openkedai/core` before it gets here.
 */

/** The shop as an e-invoice names it: the business profile and the outlet's phone and SST. */
export type Supplier = { profile: BusinessProfile; phone: string; sstNumber: string | null };

/** Who bought: a business or a person, or the general public on a consolidated e-invoice. */
export type Buyer = {
  /** The registered name, or the person's name. */
  name: string;
  tin: string;
  /** How the buyer is registered (`BRN`, `NRIC`, `PASSPORT` or `ARMY`), or `NA`. */
  idType: string;
  idNumber: string;
  /** `NA` when the buyer has none. */
  sstNumber: string;
  address: BusinessAddress;
  phone: string;
  /** Left out when empty. */
  email: string;
};

/** A MyInvois tax type (`01`, `02`, `06`, `E`…) and, for `E`, why the supply is exempt. */
export type TaxCategory = { type: string; exemption?: string };

/** Tax of one category: on a line (with its rate), or the invoice's total for a tax type. */
export type TaxSubtotal = {
  category: TaxCategory;
  taxable: Money;
  amount: Money;
  /** The rate in basis points (`600` = 6%), given on lines only. */
  rateBasisPoints?: number;
};

/** A document's or a line's tax: the amount and its subtotals. */
export type TaxTotal = { amount: Money; subtotals: TaxSubtotal[] };

/** A line of goods or services. */
export type InvoiceLine = {
  /** At most 300 characters; longer is cut. */
  description: string;
  /** A MyInvois classification code, e.g. `004` for a consolidated e-invoice. */
  classification: string;
  quantity: number;
  /** A UN/ECE unit code, e.g. `C62` (one). */
  unitCode: string;
  unitPrice: Money;
  /** Excluding tax: what LHDN calls the line's total excluding tax and its subtotal. */
  amount: Money;
  tax: TaxSubtotal;
};

/** A charge on the whole document, e.g. the service charge. */
export type Charge = { reason: string; amount: Money };

/** The document's totals (LHDN's "mathematical mappings"). Zero charges and rounding are left out. */
export type MonetaryTotal = {
  /** The lines' amounts. */
  lines: Money;
  /** Lines plus charges. */
  taxExclusive: Money;
  /** Excluding tax plus tax. */
  taxInclusive: Money;
  charges: Money;
  rounding: Money;
  /** Including tax plus rounding. */
  payable: Money;
};

/** The buyer of a consolidated e-invoice (Specific Guideline Table 3.5). */
export const GENERAL_PUBLIC: Buyer = {
  name: "General Public",
  tin: myInvois.generalTins.consumer,
  idType: "BRN",
  idNumber: "NA",
  sstNumber: "NA",
  address: { lines: ["NA"], city: "NA", postcode: "", state: "17", country: "MYS" },
  phone: "NA",
  email: "NA",
};

export const value = (text: string | number) => [{ _: text }];
const money = (amount: Money) => [{ _: Number(formatDecimal(amount, 2)), currencyID: "MYR" }];
const scheme = [{ ID: [{ _: "OTH", schemeID: "UN/ECE 5153", schemeAgencyID: "6" }] }];

function taxCategory(tax: TaxCategory) {
  return {
    ID: value(tax.type),
    ...(tax.exemption && { TaxExemptionReason: value(tax.exemption) }),
    TaxScheme: scheme,
  };
}

export function taxTotal(tax: TaxTotal) {
  return [
    {
      TaxAmount: money(tax.amount),
      TaxSubtotal: tax.subtotals.map((row) => ({
        TaxableAmount: money(row.taxable),
        TaxAmount: money(row.amount),
        ...(row.rateBasisPoints !== undefined && { Percent: value(row.rateBasisPoints / 100) }),
        TaxCategory: [taxCategory(row.category)],
      })),
    },
  ];
}

export function invoiceLine(line: InvoiceLine, index: number) {
  return {
    ID: value(String(index + 1)),
    InvoicedQuantity: [{ _: line.quantity, unitCode: line.unitCode }],
    LineExtensionAmount: money(line.amount),
    TaxTotal: taxTotal({ amount: line.tax.amount, subtotals: [line.tax] }),
    Item: [
      {
        CommodityClassification: [
          { ItemClassificationCode: [{ _: line.classification, listID: "CLASS" }] },
        ],
        Description: value(line.description.slice(0, 300)),
        OriginCountry: [{ IdentificationCode: value("MYS") }],
      },
    ],
    Price: [{ PriceAmount: money(line.unitPrice) }],
    ItemPriceExtension: [{ Amount: money(line.amount) }],
  };
}

export function charges(list: readonly Charge[]) {
  return list.map((charge) => ({
    ChargeIndicator: [{ _: true }],
    AllowanceChargeReason: value(charge.reason),
    Amount: money(charge.amount),
  }));
}

export function legalMonetaryTotal(totals: MonetaryTotal) {
  return [
    {
      LineExtensionAmount: money(totals.lines),
      TaxExclusiveAmount: money(totals.taxExclusive),
      TaxInclusiveAmount: money(totals.taxInclusive),
      ...(totals.charges !== 0 && { ChargeTotalAmount: money(totals.charges) }),
      ...(totals.rounding !== 0 && { PayableRoundingAmount: money(totals.rounding) }),
      PayableAmount: money(totals.payable),
    },
  ];
}

function postalAddress(address: BusinessAddress) {
  return [
    {
      CityName: value(address.city),
      PostalZone: value(address.postcode),
      CountrySubentityCode: value(address.state),
      AddressLine: address.lines.map((line) => ({ Line: value(line) })),
      Country: [
        { IdentificationCode: [{ _: address.country, listID: "ISO3166-1", listAgencyID: "6" }] },
      ],
    },
  ];
}

export function supplierParty({ profile, phone, sstNumber }: Supplier) {
  return {
    IndustryClassificationCode: [
      {
        _: profile.activityCode,
        name: profile.activity || (msicActivity(profile.activityCode) ?? ""),
      },
    ],
    PartyIdentification: [
      { ID: [{ _: profile.tin, schemeID: "TIN" }] },
      { ID: [{ _: profile.idNumber, schemeID: profile.idType }] },
      { ID: [{ _: sstNumber || "NA", schemeID: "SST" }] },
      { ID: [{ _: "NA", schemeID: "TTX" }] },
    ],
    PostalAddress: postalAddress(profile.address),
    PartyLegalEntity: [{ RegistrationName: value(profile.legalName) }],
    Contact: [
      {
        Telephone: value(myInvoisPhone(phone) ?? phone),
        ...(profile.email && { ElectronicMail: value(profile.email) }),
      },
    ],
  };
}

export function buyerParty(buyer: Buyer) {
  return {
    PostalAddress: postalAddress(buyer.address),
    PartyLegalEntity: [{ RegistrationName: value(buyer.name) }],
    PartyIdentification: [
      { ID: [{ _: buyer.tin, schemeID: "TIN" }] },
      { ID: [{ _: buyer.idNumber, schemeID: buyer.idType }] },
      { ID: [{ _: buyer.sstNumber, schemeID: "SST" }] },
      { ID: [{ _: "NA", schemeID: "TTX" }] },
    ],
    Contact: [
      {
        Telephone: value(buyer.phone),
        ...(buyer.email && { ElectronicMail: value(buyer.email) }),
      },
    ],
  };
}
