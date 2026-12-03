import type { Discount, PricingMode } from "../bill";
import type { SalesChannel, ServiceChargeBase } from "../country";
import type {
  OrderFieldValue,
  OrderModifier,
  OrderPaymentRecorded,
  OrderRefunded,
  OrderSplit,
  ScaleLabelRef,
  TaxSnapshot,
} from "../events";
import type { BasisPoints, Money } from "../money";
import type { MeasureUnit } from "../quantity";

/** Who did something, and when (device clock). */
export type Stamp = { at: string; by: string };

export type OrderLine = {
  lineId: string;
  productId: string;
  name: string;
  unitPrice: Money;
  quantity: number;
  modifiers: OrderModifier[];
  tax: TaxSnapshot;
  serviceCharge: boolean;
  note?: string;
  /** The seat at the table; absent for shared items. */
  seat?: number;
  /**
   * The staff member credited with the sale, when set on the line (ADR 0034); otherwise the one
   * who added it (`added.by`). See `sellerOf`.
   */
  soldBy?: string;
  discount?: Discount;
  /** The price was keyed in at the till (open price or custom amount; ADR 0038). */
  priceEntered?: true;
  /** Sold by weight or length (ADR 0039): `quantity` is thousandths of this unit. */
  unit?: MeasureUnit;
  /** Thousandths taken off the scale's reading at the till. Informational. */
  tare?: number;
  /** The scale label the line was read from. Informational. */
  scaleLabel?: ScaleLabelRef;
  added: Stamp;
  sentToKitchen?: Stamp;
  voided?: Stamp & { reason: string };
  /** Every unit moved to another order (ADR 0025); like a void, the line no longer counts. */
  moved?: Stamp & { toOrderId: string };
  /** Set when the line came from another order. */
  movedFrom?: { orderId: string; lineId: string };
  /** Kitchen stations that finished the line, by station id (ADR 0026); absent when none. */
  bumped?: { [stationId: string]: Stamp };
};

export type OrderPayment = OrderPaymentRecorded & Stamp;
export type OrderRefund = OrderRefunded & Stamp;

/** An event the reducer could not apply, kept for audit instead of being dropped silently. */
export type OrderConflict = { eventId: string; reason: string };

/** A split order's parts (ADR 0025): how it is split, and the parts paid in full so far. */
export type OrderSplitState = OrderSplit & {
  closed: { [partId: string]: Stamp & { receiptNumber: string; shiftId?: string } };
};

/** Current state of an order: a projection of its events. */
export type Order = {
  id: string;
  tenantId: string;
  outletId: string;
  status: "open" | "closed" | "cancelled";
  channel: SalesChannel;
  tableNumber?: string;
  /** The floor plan table (ADR 0025). */
  tableId?: string;
  pricing: PricingMode;
  serviceChargeBasisPoints: BasisPoints;
  serviceChargeBase: ServiceChargeBase;
  opened: Stamp & { deviceId: string };
  closed?: Stamp & { receiptNumber: string; shiftId?: string };
  cancelled?: Stamp & { reason: string; mergedInto?: string };
  /** The last time the bill was printed for checking, while open. */
  billPrinted?: Stamp;
  /** When the table of a paid order was marked free. */
  tableReleased?: Stamp;
  /** Includes voided and moved lines, which no longer count towards the bill. */
  lines: OrderLine[];
  split?: OrderSplitState;
  billDiscount?: Discount;
  /** Extra fields taken with the order (ADR 0018), in the order first set; absent when none. */
  fields?: OrderFieldValue[];
  payments: OrderPayment[];
  refunds: OrderRefund[];
  conflicts: OrderConflict[];
  /** Ids of every event applied, so applying one twice changes nothing. */
  eventIds: string[];
};

/**
 * The product id of a custom amount line (ADR 0038): a line with no product, its name and
 * price typed at the till. It never goes to the kitchen.
 */
export const CUSTOM_PRODUCT_ID = "custom";

export function isCustomLine(line: Pick<OrderLine, "productId">): boolean {
  return line.productId === CUSTOM_PRODUCT_ID;
}
