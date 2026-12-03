/**
 * Declarative items a plugin adds to the POS app (ADR 0018). They are data, not
 * code: the hub serves them, the app caches them and uses them offline.
 */

/** Text shown to people: one string, or one per language (English required). */
export type LocalizedText = string | { en: string; ms?: string; "zh-Hans"?: string };

/** Where an order is sold; `retail` is a shop's till (ADR 0038). */
export type SalesChannel = "dine_in" | "takeaway" | "delivery" | "retail";

/**
 * An extra payment type, for example "GrabPay" or "Touch 'n Go". Recorded as one
 * of the built-in methods, so reports and cash counts keep working; its name is
 * kept on the payment and printed on the receipt.
 */
export type Tender = {
  /** Unique within the plugin: lowercase letters, digits, `-` and `_`. */
  id: string;
  name: LocalizedText;
  method: "card" | "qr" | "ewallet" | "other";
  /** Whether the cashier enters a reference (approval code, transaction id). Default `none`. */
  reference?: "none" | "optional" | "required";
  /** Whether the cashier enters the card's last 4 digits. Default `none`. */
  last4?: "none" | "optional" | "required";
  /**
   * Taken by the plugin's payment provider (`api.payments`) through the hub, instead of
   * being typed in by the cashier. Added in plugin API 2.
   */
  integrated?: boolean;
};

/**
 * Text or a QR code at the foot of the receipt. Both may use placeholders,
 * filled in on the device when the receipt is printed: `{receiptNumber}`,
 * `{outletName}`, `{total}` (formatted, e.g. `RM12.90`), `{totalSen}` (e.g. `1290`)
 * and `{date}` (YYYY-MM-DD).
 */
export type ReceiptBlock = {
  id: string;
  text?: LocalizedText;
  /** QR code contents, usually a URL. */
  qr?: string;
  /** Only on orders in these channels. Default: all. */
  channels?: readonly SalesChannel[];
};

/** An extra field taken with an order, for example a car plate or a pager number. */
export type OrderField = {
  id: string;
  label: LocalizedText;
  type: "text" | "number" | "phone";
  /** The order can't be paid until it is filled. Default false. */
  required?: boolean;
  /** Default 60, at most 200. */
  maxLength?: number;
  /** Only on orders in these channels. Default: all. */
  channels?: readonly SalesChannel[];
  /** Print the value on the receipt and/or kitchen ticket. Default: neither. */
  print?: { receipt?: boolean; kitchen?: boolean };
};

export type Contributions = {
  tenders?: readonly Tender[];
  receiptBlocks?: readonly ReceiptBlock[];
  orderFields?: readonly OrderField[];
};
