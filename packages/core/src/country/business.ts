/**
 * The legal entity behind an outlet, as a tax authority's e-invoicing asks for it. Each country
 * pack checks the values (Malaysia: MyInvois, `@openkedai/country-my`). The receipt keeps
 * printing the outlet's own name and free-text address.
 */
export type BusinessProfile = {
  /** The registered name, which may differ from the outlet's trading name. */
  legalName: string;
  /** Tax identification number. */
  tin: string;
  /** How the business is registered (Malaysia: `BRN`, `NRIC`, `PASSPORT` or `ARMY`). */
  idType: string;
  idNumber: string;
  /** Industry classification (Malaysia: a 5-digit MSIC code) and its description. */
  activityCode: string;
  activity: string;
  /** Optional contact email. The phone is the outlet's. */
  email: string;
  address: BusinessAddress;
  /** Overrides of the pack's e-invoice tax type for some tax codes, e.g. `{ SR8: "01" }`. */
  taxTypes: Record<string, string>;
};

export type BusinessAddress = {
  /** One to three lines. */
  lines: string[];
  city: string;
  postcode: string;
  /** A state code from the pack (Malaysia: `01` to `16`). */
  state: string;
  /** ISO 3166-1 alpha-3, e.g. `MYS`. */
  country: string;
};
