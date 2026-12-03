import {
  type EventPayloads,
  type EventType,
  MAX_MEASURED_QUANTITY,
  MAX_STOCK_LINES,
  MAX_STOCK_QUANTITY,
  MEASURE_UNITS,
  type Money,
  PAYMENT_METHODS,
  SALES_CHANNELS,
  SERVICE_CHARGE_BASES,
  sen,
  TAX_KINDS,
} from "@openkedai/core";
import { z } from "zod";
import { relax } from "./relax";

/** Integer sen. */
export const money = z
  .number()
  .refine(Number.isSafeInteger, "Expected a whole number of sen")
  .transform((value): Money => sen(value));
const nonNegativeMoney = money.refine((value) => value >= 0, "Expected zero or more");
const basisPoints = z.number().int().min(0).max(10_000);
const quantity = z.number().int().min(1);
export const id = z.string().min(1).max(64);
const text = z.string().max(500);
const reason = z.string().trim().min(1, "A reason is required").max(500);

const discount = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("percent"), basisPoints }),
  z.strictObject({ type: z.literal("amount"), amount: nonNegativeMoney }),
]);

const modifier = z.strictObject({
  modifierId: id,
  name: text,
  price: money,
  quantity: quantity.optional(),
  per: z.enum(["unit", "line"]).optional(),
});

const paymentMethod = z.enum(PAYMENT_METHODS);
const seat = z.number().int().min(0).max(99);
const tableName = z.string().min(1).max(20);
const units = z.number().int().min(1).max(1000);

const itemAdded = z.strictObject({
  lineId: id,
  productId: id,
  name: text,
  unitPrice: nonNegativeMoney,
  quantity,
  modifiers: z.array(modifier).max(50),
  tax: z.strictObject({ code: id, kind: z.enum(TAX_KINDS), rateBasisPoints: basisPoints }),
  serviceCharge: z.boolean(),
  note: text.optional(),
  seat: seat.optional(),
  // Who is credited with the sale (ADR 0034); informational, it changes no total.
  soldBy: id.optional(),
  // The price was keyed in at the till (ADR 0038); informational, unitPrice is the price.
  priceEntered: z.literal(true).optional(),
  // Sold by weight or length (ADR 0039): quantity is thousandths of this unit. Changes money;
  // the cap of MAX_MEASURED_QUANTITY is the reducer's, as this object is extended for moves.
  unit: z.enum(MEASURE_UNITS).optional(),
  // Thousandths taken off the scale's reading at the till; informational.
  tare: z.number().int().min(1).max(MAX_MEASURED_QUANTITY).optional(),
  // The scale label the line was read from; informational.
  scaleLabel: z
    .strictObject({
      code: z.string().regex(/^2\d{12}$/),
      embedded: z.enum(["price", "weight"]),
      estimatedQuantity: z.number().int().min(1).max(MAX_MEASURED_QUANTITY).optional(),
    })
    .optional(),
});

const split = z.discriminatedUnion("by", [
  z.strictObject({
    by: z.literal("items"),
    parts: z
      .array(
        z.strictObject({
          partId: id,
          seat: seat.optional(),
          lines: z.array(z.strictObject({ lineId: id, units, of: units })).max(200),
        }),
      )
      .max(20),
  }),
  z.strictObject({
    by: z.literal("equal"),
    parts: z.array(z.strictObject({ partId: id })).max(20),
  }),
  z.strictObject({
    by: z.literal("amount"),
    parts: z.array(z.strictObject({ partId: id, amount: nonNegativeMoney.optional() })).max(20),
  }),
]);
const serviceChargeBase = z.enum(SERVICE_CHARGE_BASES);

// Stock (ADR 0040): lines of products, each product once; amounts in thousandths.
const productLines = <T extends z.ZodRawShape>(shape: T) =>
  z
    .array(z.strictObject({ productId: id, ...shape }))
    .min(1)
    .max(MAX_STOCK_LINES)
    .refine(
      (lines) =>
        new Set(lines.map((line) => (line as { productId: string }).productId)).size ===
        lines.length,
      "Each product once",
    );
const stockAmount = z.number().int().min(-MAX_STOCK_QUANTITY).max(MAX_STOCK_QUANTITY);
/** A short code: a newer release may write codes this one doesn't know, and they read fine. */
const code = z.string().regex(/^[a-z][a-z_]{0,39}$/);
const timestamp = z.iso.datetime({ offset: true });

/** One schema per event type. Strict: unknown fields are rejected, so payload changes need a new schema version. */
export const payloadSchemas = {
  "order.opened": z.strictObject({
    channel: z.enum(SALES_CHANNELS),
    tableNumber: tableName.optional(),
    tableId: id.optional(),
    pricing: z.enum(["exclusive", "inclusive"]),
    serviceChargeBasisPoints: basisPoints,
    serviceChargeBase,
  }),
  "order.item_added": itemAdded,
  "order.item_changed": z.strictObject({
    lineId: id,
    quantity: quantity.optional(),
    modifiers: z.array(modifier).max(50).optional(),
    note: text.optional(),
    seat: seat.optional(),
    soldBy: id.optional(),
  }),
  "order.item_voided": z.strictObject({ lineId: id, reason }),
  "order.discount_applied": z.strictObject({
    target: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("bill") }),
      z.strictObject({ kind: z.literal("line"), lineId: id }),
    ]),
    discount: discount.nullable(),
    reason: text.optional(),
  }),
  "order.service_charge_set": z.strictObject({
    basisPoints,
    base: serviceChargeBase.optional(),
  }),
  "order.sent_to_kitchen": z.strictObject({ lineIds: z.array(id).min(1) }),
  "order.fields_set": z.strictObject({
    fields: z
      .array(
        z.strictObject({
          // `<source>:<id>`, e.g. `drive-thru:plate`.
          fieldId: id,
          label: z.string().trim().min(1).max(200),
          value: z.string().max(200),
          receipt: z.boolean(),
          kitchen: z.boolean(),
        }),
      )
      .min(1)
      .max(10),
  }),
  "order.payment_recorded": z.strictObject({
    paymentId: id,
    method: paymentMethod,
    amount: nonNegativeMoney,
    rounding: money,
    tendered: nonNegativeMoney.optional(),
    change: nonNegativeMoney.optional(),
    reference: text.optional(),
    shiftId: id.optional(),
    tender: z.strictObject({ id, name: z.string().trim().min(1).max(200) }).optional(),
    partId: id.optional(),
    authCode: z.string().trim().min(1).max(40).optional(),
    cardBrand: z.string().trim().min(1).max(40).optional(),
    // Only ever the last 4 digits: a longer number here would be card data we must not keep.
    last4: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    provider: z
      .strictObject({
        id: z.string().trim().min(1).max(60),
        ref: z.string().trim().min(1).max(200),
        terminalId: z.string().trim().min(1).max(200).optional(),
      })
      .optional(),
  }),
  "order.closed": z.strictObject({
    receiptNumber: z.string().min(1).max(40),
    shiftId: id.optional(),
  }),
  "order.refunded": z.strictObject({
    refundId: id,
    method: paymentMethod,
    amount: nonNegativeMoney,
    reason,
    lineIds: z.array(id).optional(),
    lines: z
      .array(
        z.strictObject({
          lineId: id,
          quantity,
          net: nonNegativeMoney,
          tax: nonNegativeMoney,
          serviceCharge: nonNegativeMoney,
          // Back on the shelf unless false (ADR 0040); informational, it changes no money.
          restock: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(200)
      .optional(),
    rounding: money.optional(),
    shiftId: id.optional(),
  }),
  "order.split_set": z.strictObject({ split: split.nullable() }),
  "order.part_closed": z.strictObject({
    partId: id,
    receiptNumber: z.string().min(1).max(40),
    shiftId: id.optional(),
  }),
  "order.items_moved_out": z.strictObject({
    moveId: id,
    toOrderId: id,
    lines: z
      .array(z.strictObject({ lineId: id, quantity }))
      .min(1)
      .max(200),
  }),
  "order.items_moved_in": z.strictObject({
    moveId: id,
    fromOrderId: id,
    lines: z
      .array(
        itemAdded.extend({
          discount: discount.optional(),
          sentToKitchen: z.boolean().optional(),
          fromLineId: id,
        }),
      )
      .min(1)
      .max(200),
  }),
  "order.table_set": z.strictObject({ tableId: id.optional(), tableNumber: tableName.optional() }),
  "order.bill_printed": z.strictObject({}),
  "order.cancelled": z.strictObject({ reason, mergedInto: id.optional() }),
  "order.table_released": z.strictObject({}),
  "order.kitchen_bumped": z.strictObject({ stationId: id, lineIds: z.array(id).min(1).max(200) }),
  "order.kitchen_recalled": z.strictObject({ stationId: id, lineIds: z.array(id).min(1).max(200) }),
  "shift.opened": z.strictObject({
    shiftId: id,
    number: z.number().int().min(1),
    openingFloat: nonNegativeMoney,
  }),
  "shift.cash_movement": z.strictObject({
    shiftId: id,
    direction: z.enum(["in", "out"]),
    amount: nonNegativeMoney,
    reason,
  }),
  "shift.closed": z.strictObject({ shiftId: id, countedCash: nonNegativeMoney }),
  // Attendance (ADR 0034): whose it is in the payload; who recorded it in the envelope.
  "staff.clocked_in": z.strictObject({ staffMemberId: id }),
  "staff.clocked_out": z.strictObject({ staffMemberId: id }),
  "staff.attendance_corrected": z.strictObject({
    staffMemberId: id,
    add: z.strictObject({ kind: z.enum(["in", "out"]), at: timestamp }).optional(),
    remove: id.optional(),
    reason,
  }),
  "stock.received": z.strictObject({
    movementId: id,
    lines: productLines({ quantity: z.number().int().min(1).max(MAX_STOCK_QUANTITY) }),
    supplier: z.string().trim().min(1).max(200).optional(),
    reference: z.string().trim().min(1).max(100).optional(),
    note: text.optional(),
  }),
  "stock.adjusted": z.strictObject({
    movementId: id,
    lines: productLines({ delta: stockAmount.refine((delta) => delta !== 0, "Not zero") }),
    reason: code,
    note: text.optional(),
  }),
  "stock.counted": z.strictObject({
    takeId: id,
    lines: productLines({
      counted: z.number().int().min(0).max(MAX_STOCK_QUANTITY),
      expected: stockAmount,
    }),
    source: code,
    note: text.optional(),
  }),
} satisfies { [T in EventType]: z.ZodType<EventPayloads[T], unknown> };

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export const envelopeFields = {
  id: z.string().regex(ULID, "Expected a ULID"),
  schemaVersion: z.number().int().min(1),
  tenantId: id,
  outletId: id,
  deviceId: id,
  staffId: id,
  deviceSeq: z.number().int().min(1),
  occurredAt: timestamp,
  receivedAt: timestamp.optional(),
};

function envelope<T extends EventType>(type: T) {
  const isOrderEvent = type.startsWith("order.");
  return z.strictObject({
    ...envelopeFields,
    type: z.literal(type),
    // Order events must name their order; other events must not.
    orderId: isOrderEvent ? id : z.undefined().optional(),
    payload: payloadSchemas[type],
  });
}

const readable = new Map<EventType, z.ZodType>();

/**
 * How an event of a known type is read when it comes from another device or the hub (ADR 0030):
 * envelope fields this release doesn't know are dropped (the store keeps the envelope in fixed
 * columns), payload fields it doesn't know are kept as received, at any depth. What it knows is
 * checked as strictly as in `eventSchema`.
 */
export function readableEventSchema(type: EventType): z.ZodType {
  let schema = readable.get(type);
  if (!schema) {
    schema = z.object({
      ...envelopeFields,
      type: z.literal(type),
      orderId: type.startsWith("order.") ? id : z.undefined().optional(),
      payload: relax(payloadSchemas[type] as z.ZodType, "keep"),
    });
    readable.set(type, schema);
  }
  return schema;
}

export const eventSchema = z.discriminatedUnion("type", [
  envelope("order.opened"),
  envelope("order.item_added"),
  envelope("order.item_changed"),
  envelope("order.item_voided"),
  envelope("order.discount_applied"),
  envelope("order.service_charge_set"),
  envelope("order.sent_to_kitchen"),
  envelope("order.fields_set"),
  envelope("order.payment_recorded"),
  envelope("order.closed"),
  envelope("order.refunded"),
  envelope("order.split_set"),
  envelope("order.part_closed"),
  envelope("order.items_moved_out"),
  envelope("order.items_moved_in"),
  envelope("order.table_set"),
  envelope("order.bill_printed"),
  envelope("order.cancelled"),
  envelope("order.table_released"),
  envelope("order.kitchen_bumped"),
  envelope("order.kitchen_recalled"),
  envelope("shift.opened"),
  envelope("shift.cash_movement"),
  envelope("shift.closed"),
  envelope("staff.clocked_in"),
  envelope("staff.clocked_out"),
  envelope("staff.attendance_corrected"),
  envelope("stock.received"),
  envelope("stock.adjusted"),
  envelope("stock.counted"),
]);
