import type { Discount, PricingMode } from "../bill";
import type { SalesChannel, ServiceChargeBase, TaxKind } from "../country";
import type { BasisPoints, Money } from "../money";
import type { MeasureUnit } from "../quantity";

export type OrderOpened = {
  channel: SalesChannel;
  /** The table's name as shown and printed, e.g. `5` or `Patio 2`. */
  tableNumber?: string;
  /** The floor plan table (ADR 0025), when the order was opened on one. */
  tableId?: string;
  /** Settings captured when the order opens, so replaying it never depends on later changes. */
  pricing: PricingMode;
  serviceChargeBasisPoints: BasisPoints;
  serviceChargeBase: ServiceChargeBase;
};

export type OrderModifier = {
  modifierId: string;
  name: string;
  price: Money;
  quantity?: number;
  per?: "unit" | "line";
};

/** The tax code as it was when the item was added, so later rate changes don't alter old orders. */
export type TaxSnapshot = {
  code: string;
  kind: TaxKind;
  rateBasisPoints: BasisPoints;
};

/** The scale label a line was read from (ADR 0039). Informational. */
export type ScaleLabelRef = {
  /** The 13-digit code as scanned and normalised. */
  code: string;
  embedded: "price" | "weight";
  /** Price labels of measured products: the label's price ÷ the price per unit, thousandths, half up. */
  estimatedQuantity?: number;
};

export type OrderItemAdded = {
  lineId: string;
  productId: string;
  name: string;
  unitPrice: Money;
  quantity: number;
  modifiers: OrderModifier[];
  tax: TaxSnapshot;
  serviceCharge: boolean;
  note?: string;
  /** The seat at the table (1, 2, 3…), for splitting by seat; absent for shared items. */
  seat?: number;
  /**
   * The staff member credited with the sale (ADR 0034), when it isn't the one who added the
   * line (the envelope's `staffId`). Informational: it changes no total, tax or payment.
   */
  soldBy?: string;
  /**
   * The price was keyed in at the till: an open-price product or a custom amount (ADR 0038).
   * Informational: `unitPrice` is the price either way.
   */
  priceEntered?: true;
  /**
   * Sold by weight or length (ADR 0039): `quantity` is thousandths of this unit, and every later
   * quantity about the line (changes, moves, splits' units excepted, refunds) is too. Changes
   * money: absent, the quantity is pieces, as in every event before it.
   */
  unit?: MeasureUnit;
  /** Thousandths taken off the scale's reading at the till. Informational. */
  tare?: number;
  /** The scale label the line was read from. Informational. */
  scaleLabel?: ScaleLabelRef;
};

/** Changes only the fields present. */
export type OrderItemChanged = {
  lineId: string;
  quantity?: number;
  modifiers?: OrderModifier[];
  note?: string;
  /** 0 makes the item shared (no seat). */
  seat?: number;
  /** Credits the sale to another staff member (ADR 0034). */
  soldBy?: string;
};

export type OrderItemVoided = {
  lineId: string;
  /** Required: why the item was voided. */
  reason: string;
};

export type OrderDiscountApplied = {
  /** The whole bill, or one line. */
  target: { kind: "bill" } | { kind: "line"; lineId: string };
  /** `null` removes the discount on the target. */
  discount: Discount | null;
  reason?: string;
};

export type OrderServiceChargeSet = {
  basisPoints: BasisPoints;
  base?: ServiceChargeBase;
};

export type OrderSentToKitchen = {
  lineIds: string[];
};

export type PaymentMethod = "cash" | "card" | "qr" | "ewallet" | "other";

export type OrderPaymentRecorded = {
  paymentId: string;
  method: PaymentMethod;
  /** Paid towards the bill. For cash, after rounding. */
  amount: Money;
  /** Cash rounding adjustment included in `amount`; 0 for other methods. */
  rounding: Money;
  /** Cash handed over, when known. */
  tendered?: Money;
  change?: Money;
  /** Card approval code, QR transaction id, etc. */
  reference?: string;
  /** The shift (cash drawer session) the payment was taken in, if one was open. */
  shiftId?: string;
  /**
   * The extra payment type used (ADR 0018), e.g. `{ id: "grab:grabpay", name: "GrabPay" }`,
   * its name kept as shown when paid. `method` still says how it is counted.
   */
  tender?: { id: string; name: string };
  /** On a split order (ADR 0025): the part this pays towards. Required there, absent otherwise. */
  partId?: string;
  /** A card payment's approval (authorisation) code, from the terminal or the cashier (M12). */
  authCode?: string;
  /** The card's brand as the provider names it, e.g. `visa`. Never the card number. */
  cardBrand?: string;
  /** The card number's last 4 digits, when the provider or the cashier gives them. */
  last4?: string;
  /** The integration that took the payment (ADR 0027): never raw provider payloads. */
  provider?: PaymentProviderRef;
};

/**
 * Which integration took a payment, and its own id for it (ADR 0027), e.g.
 * `{ id: "stripe", ref: "pi_3Q…", terminalId: "tmr_F…" }`.
 */
export type PaymentProviderRef = {
  /** The plugin or driver id. */
  id: string;
  /** The provider's id for the payment, to find it in the provider's dashboard. */
  ref: string;
  terminalId?: string;
};

/** One extra field's value on an order (ADR 0018), with its label and where it prints. */
export type OrderFieldValue = {
  fieldId: string;
  label: string;
  value: string;
  receipt: boolean;
  kitchen: boolean;
};

/** Sets order fields by id; an empty value clears that field. Other fields are kept. */
export type OrderFieldsSet = { fields: OrderFieldValue[] };

export type OrderClosed = {
  /** `{outletCode}-{deviceCode}-{dailySeq}`, e.g. `KL1-T2-0042`. */
  receiptNumber: string;
  /** The shift the order closed in; its sales count towards that shift's report. */
  shiftId?: string;
};

/**
 * One line's part of a refund (ADR 0025): how many units, and their share of the line's
 * amounts, computed by `refundShare` in core so later refunds of the same line add up
 * exactly to what was sold.
 */
export type RefundLine = {
  lineId: string;
  quantity: number;
  /** After discounts; includes tax when prices are inclusive (like `BillLine.net`). */
  net: Money;
  tax: Money;
  serviceCharge: Money;
  /**
   * Whether the goods go back on the shelf (ADR 0040). `false`: written off; absent or `true`:
   * back on the shelf, as every refund before M16 is read. Informational: it changes no money.
   */
  restock?: boolean;
};

export type OrderRefunded = {
  refundId: string;
  method: PaymentMethod;
  /** Money handed back. For cash, after rounding. */
  amount: Money;
  reason: string;
  /** Lines being refunded, if not the whole order. Superseded by `lines`. */
  lineIds?: string[];
  /** The units refunded, line by line, with their amounts and tax (ADR 0025). */
  lines?: RefundLine[];
  /** Cash rounding included in `amount`; 0 or absent for other methods. */
  rounding?: Money;
  /** The shift the refund was paid out in, if one was open. */
  shiftId?: string;
};

/**
 * How a bill is split (ADR 0025). Each part pays separately and gets its own receipt.
 *
 * - `items`: each part takes units of lines. For every line, its entries across parts
 *   share one `of` and their `units` add up to it: units of the quantity (`of` = quantity),
 *   or equal shares of a shared item (`of` = how many parts share it).
 * - `equal`: every part pays the same, to the sen.
 * - `amount`: every part but the last pays its `amount`; the last pays the rest.
 */
export type OrderSplit =
  | {
      by: "items";
      parts: {
        partId: string;
        /** Set when the part is one seat's items. */
        seat?: number;
        lines: { lineId: string; units: number; of: number }[];
      }[];
    }
  | { by: "equal"; parts: { partId: string }[] }
  | { by: "amount"; parts: { partId: string; amount?: Money }[] };

/** Sets the order's split, or removes it (`null`). Only while nothing has been paid. */
export type OrderSplitSet = { split: OrderSplit | null };

/** A part of a split order is paid in full and has its receipt. */
export type OrderPartClosed = {
  partId: string;
  /**
   * The order's receipt number, from the first part to close; the part's receipt prints
   * it with the part's number, e.g. `KL1-T2-0042/2`.
   */
  receiptNumber: string;
  shiftId?: string;
};

/** A line as it moves to another order, with what it had on the first one. */
export type MovedLine = Flat<
  OrderItemAdded & {
    discount?: Discount;
    sentToKitchen?: boolean;
    /** The line it came from on the other order. */
    fromLineId: string;
  }
>;

/** One object type instead of an intersection, so it compares equal to the schema's type. */
type Flat<T> = { [K in keyof T]: T[K] };

/** Units of lines leave this order for `toOrderId` (moving items, merging tables). */
export type OrderItemsMovedOut = {
  moveId: string;
  toOrderId: string;
  lines: { lineId: string; quantity: number }[];
};

/** The other half of a move: the lines arrive from `fromOrderId`, with new line ids. */
export type OrderItemsMovedIn = {
  moveId: string;
  fromOrderId: string;
  lines: MovedLine[];
};

/** Moves the order to another table, or takes it off its table (both absent). */
export type OrderTableSet = { tableId?: string; tableNumber?: string };

/** The bill was printed for the customer to check before paying (table status). */
export type OrderBillPrinted = Record<string, never>;

/**
 * Ends an open order that has nothing left to pay for and no payments: opened by mistake,
 * every item voided or moved, or merged into another table's order.
 */
export type OrderCancelled = { reason: string; mergedInto?: string };

/** The table of a paid order is cleared and free again (table status). */
export type OrderTableReleased = Record<string, never>;

/**
 * A kitchen station finished these lines (ADR 0026): they leave its screen. Written by a
 * kitchen display; accepted whatever the order's status, since food is often cooked after
 * paying.
 */
export type OrderKitchenBumped = { stationId: string; lineIds: string[] };

/** Brings bumped lines back onto a kitchen station's screen (ADR 0026). */
export type OrderKitchenRecalled = { stationId: string; lineIds: string[] };

/**
 * A shift is one device's cash drawer session: opened with a float, closed with
 * the cash counted. Its report (X while open, Z once closed) covers the orders
 * closed and the payments taken on that device while it was open.
 */
export type ShiftOpened = {
  shiftId: string;
  /** 1, 2, 3… per device: the Z-report number. */
  number: number;
  /** Cash in the drawer at the start. */
  openingFloat: Money;
};

export type ShiftCashMovement = {
  shiftId: string;
  direction: "in" | "out";
  amount: Money;
  reason: string;
};

export type ShiftClosed = {
  shiftId: string;
  /** Cash counted in the drawer at the end. */
  countedCash: Money;
};

/**
 * A staff member starts work (ADR 0034). The envelope's `staffId` is who recorded it (signed in
 * on the device); `staffMemberId` is whose attendance it is. Independent of shifts (ADR 0017).
 */
export type StaffClockedIn = { staffMemberId: string };

/** A staff member stops work (ADR 0034). */
export type StaffClockedOut = { staffMemberId: string };

/**
 * An owner or manager fixes someone's attendance (ADR 0034): adds a clock-in or clock-out that
 * was missed, removes a wrong one, or both at once to move one. The envelope's `staffId` is who
 * made the correction. Clock events are never edited.
 */
export type StaffAttendanceCorrected = {
  staffMemberId: string;
  /** A clock-in or clock-out to add, at a time written with its UTC offset. */
  add?: { kind: "in" | "out"; at: string };
  /** The id of the event whose clock time is wrong: a clock event, or an earlier correction. */
  remove?: string;
  reason: string;
};

/**
 * Goods received into stock (ADR 0040). Quantities are thousandths (one piece is 1,000). Never
 * carries a cost: costs stay on the hub.
 */
export type StockReceived = {
  movementId: string;
  /** Each product once. `quantity`: thousandths received, at least 1. */
  lines: { productId: string; quantity: number }[];
  supplier?: string;
  reference?: string;
  note?: string;
};

/** Stock changed for a reason (ADR 0040): damaged, found, used in the shop… */
export type StockAdjusted = {
  movementId: string;
  /** Each product once. `delta`: signed thousandths, never 0. */
  lines: { productId: string; delta: number }[];
  /** A short code (`STOCK_REASONS`, or any other lowercase code a newer release writes). */
  reason: string;
  note?: string;
};

/**
 * Part of a stock take (ADR 0040). Each line moves stock by `counted − expected`, what the
 * counting side's projection showed when it counted, so counts converge like every movement.
 */
export type StockCounted = {
  /** The stock take these lines belong to; a take may span several events. */
  takeId: string;
  /** Each product once. */
  lines: { productId: string; counted: number; expected: number }[];
  /** `device`, `csv`, `import`, `office`, `product` (a count when tracking is switched on). */
  source: string;
  note?: string;
};
