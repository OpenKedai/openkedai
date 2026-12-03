import type { SalesChannel } from "../country";
import type { LocalizedText, OrderField, PosExtras, ReceiptBlock, Tender } from "./types";

/** The text in `language`, falling back to English. */
export function localize(text: LocalizedText, language: string): string {
  if (typeof text === "string") return text;
  return (text as Record<string, string | undefined>)[language] ?? text.en;
}

/** Whether a receipt block or order field applies to an order in `channel`. */
export function appliesTo(
  item: { channels?: readonly SalesChannel[] | undefined },
  channel: SalesChannel,
): boolean {
  return !item.channels || item.channels.includes(channel);
}

/** The receipt blocks and order fields that apply to an order in `channel`. */
export function extrasForChannel(extras: PosExtras, channel: SalesChannel): PosExtras {
  return {
    tenders: extras.tenders,
    receiptBlocks: extras.receiptBlocks.filter((block) => appliesTo(block, channel)),
    orderFields: extras.orderFields.filter((field) => appliesTo(field, channel)),
  };
}

/** Values for receipt block placeholders, already formatted for print. */
export type PlaceholderValues = {
  receiptNumber: string;
  outletName: string;
  /** Formatted total, e.g. `RM12.90`. */
  total: string;
  /** Total in sen, e.g. `1290`. */
  totalSen: string;
  /** YYYY-MM-DD. */
  date: string;
};

/**
 * Replaces `{receiptNumber}`, `{outletName}`, `{total}`, `{totalSen}` and
 * `{date}`. Unknown placeholders are left as they are.
 */
export function fillPlaceholders(template: string, values: PlaceholderValues): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(values, name) ? values[name as keyof PlaceholderValues] : match,
  );
}

/** A receipt block ready to print: text in the receipt's language, placeholders filled. */
export type ResolvedReceiptBlock = { id: string; text?: string; qr?: string };

export function resolveReceiptBlocks(
  blocks: readonly ReceiptBlock[],
  language: string,
  values: PlaceholderValues,
): ResolvedReceiptBlock[] {
  return blocks.map((block) => ({
    id: block.id,
    ...(block.text !== undefined && {
      text: fillPlaceholders(localize(block.text, language), values),
    }),
    ...(block.qr !== undefined && { qr: fillPlaceholders(block.qr, values) }),
  }));
}

/**
 * Checks an order field's value: trimmed, within `maxLength`, digits for a
 * number, digits and `+ -()` spaces for a phone. Returns the cleaned value or
 * a problem: `required`, `tooLong` or `invalid`.
 */
export function checkFieldValue(
  field: OrderField,
  value: string,
): { value: string } | { problem: "required" | "tooLong" | "invalid" } {
  const cleaned = value.trim();
  if (cleaned === "") return field.required ? { problem: "required" } : { value: "" };
  if (cleaned.length > field.maxLength) return { problem: "tooLong" };
  const pattern =
    field.type === "number" ? /^\d+$/ : field.type === "phone" ? /^\+?[\d\s()-]+$/ : /./;
  return pattern.test(cleaned) ? { value: cleaned } : { problem: "invalid" };
}

/** The longest approval code or transaction id kept on a payment. */
export const MAX_REFERENCE = 40;

export type TenderDetailsProblem =
  | "referenceRequired"
  | "referenceTooLong"
  | "last4Required"
  | "last4Invalid";

/**
 * Checks what the cashier typed for a payment type: an approval code and the card's last 4
 * digits, each kept only when the type asks for it. Returns the cleaned details or a problem.
 */
export function checkTenderDetails(
  tender: Pick<Tender, "reference" | "last4">,
  input: { reference?: string; last4?: string },
): { reference?: string; last4?: string } | { problem: TenderDetailsProblem } {
  const reference = tender.reference === "none" ? "" : (input.reference ?? "").trim();
  const last4 = tender.last4 === "none" ? "" : (input.last4 ?? "").trim();
  if (tender.reference === "required" && reference === "") return { problem: "referenceRequired" };
  if (reference.length > MAX_REFERENCE) return { problem: "referenceTooLong" };
  if (tender.last4 === "required" && last4 === "") return { problem: "last4Required" };
  if (last4 !== "" && !/^\d{4}$/.test(last4)) return { problem: "last4Invalid" };
  return { ...(reference && { reference }), ...(last4 && { last4 }) };
}
