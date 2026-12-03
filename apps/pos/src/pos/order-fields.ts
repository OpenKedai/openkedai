import {
  checkFieldValue,
  extrasForChannel,
  localize,
  type Order,
  type OrderField,
  type OrderFieldValue,
  type PosExtras,
} from "@openkedai/core";
import type { PosContext } from "./context";
import { getOrder, record } from "./orders";

/**
 * Saves order fields (ADR 0018) with their labels in `language`. An empty value
 * clears a field; values that didn't change are left out.
 */
export async function setOrderFields(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  values: readonly { field: OrderField; value: string }[],
  language: string,
): Promise<Order> {
  const order = await getOrder(ctx, orderId);
  const current = new Map((order.fields ?? []).map((field) => [field.fieldId, field.value]));
  const fields: OrderFieldValue[] = [];
  for (const { field, value } of values) {
    const checked = checkFieldValue(field, value);
    if ("problem" in checked && checked.problem !== "required") {
      throw new OrderFieldError(field, checked.problem);
    }
    const cleaned = "value" in checked ? checked.value : "";
    if ((current.get(field.id) ?? "") === cleaned) continue;
    fields.push({
      fieldId: field.id,
      label: localize(field.label, language),
      value: cleaned,
      receipt: field.print.receipt,
      kitchen: field.print.kitchen,
    });
  }
  return fields.length > 0 ? record(ctx, staffId, orderId, "order.fields_set", { fields }) : order;
}

/** Required order fields that apply to the order's channel and are still empty. */
export function missingFields(order: Order, extras: PosExtras): OrderField[] {
  const filled = new Set((order.fields ?? []).map((field) => field.fieldId));
  return extrasForChannel(extras, order.channel).orderFields.filter(
    (field) => field.required && !filled.has(field.id),
  );
}

export class OrderFieldError extends Error {
  readonly field: OrderField;
  readonly problem: "tooLong" | "invalid";

  constructor(field: OrderField, problem: "tooLong" | "invalid") {
    super(`${typeof field.label === "string" ? field.label : field.label.en}: ${problem}`);
    this.name = "OrderFieldError";
    this.field = field;
    this.problem = problem;
  }
}
