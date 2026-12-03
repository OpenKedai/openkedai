import type { SalesChannel } from "../country";
import type { PaymentMethod } from "../events";

/** Text for people: one string, or one per language with English required. */
export type LocalizedText = string | { en: string; ms?: string; "zh-Hans"?: string };

/** Whether the cashier is asked for a detail of a payment. */
export type Ask = "none" | "optional" | "required";

/**
 * An extra payment type, e.g. "GrabPay" or "Maybank card": one the owner defines (M12) or
 * one a plugin adds (ADR 0018). Recorded as a built-in method so reports and cash counts
 * keep working; its name is kept on the payment.
 */
export type Tender = {
  /** Unique across all sources, e.g. `grab:grabpay` for a plugin's tender. */
  id: string;
  name: LocalizedText;
  method: Exclude<PaymentMethod, "cash">;
  /** An approval code or transaction id, typed by the cashier. */
  reference: Ask;
  /** The card number's last 4 digits, typed by the cashier. */
  last4: Ask;
  /**
   * Taken by the plugin through the hub (ADR 0027), e.g. a card reader or a DuitNow QR for
   * the exact amount, instead of being typed in by the cashier.
   */
  integrated?: boolean;
};

/** Text or a QR code at the foot of the receipt, with placeholders (see `fillPlaceholders`). */
export type ReceiptBlock = {
  id: string;
  text?: LocalizedText;
  qr?: string;
  /** Only on orders in these channels; absent means all. */
  channels?: readonly SalesChannel[];
};

/** An extra field taken with an order, e.g. a car plate or a pager number. */
export type OrderField = {
  id: string;
  label: LocalizedText;
  type: "text" | "number" | "phone";
  required: boolean;
  maxLength: number;
  channels?: readonly SalesChannel[];
  print: { receipt: boolean; kitchen: boolean };
};

/** Declarative items the POS app shows, from plugins or (later) the owner's settings. */
export type PosExtras = {
  tenders: readonly Tender[];
  receiptBlocks: readonly ReceiptBlock[];
  orderFields: readonly OrderField[];
};

export const NO_EXTRAS: PosExtras = { tenders: [], receiptBlocks: [], orderFields: [] };
