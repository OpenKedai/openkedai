import {
  CUSTOM_PRODUCT_ID,
  type Money,
  newProductDefaults,
  type Order,
  type OrderLine,
  type SalesChannel,
} from "@openkedai/core";
import {
  type ModifierGroup,
  newId,
  type Product,
  taxSnapshotFor as sharedTaxSnapshotFor,
} from "@openkedai/db";
import { assertCanSell } from "./attendance";
import { currentOutlet, type PosContext } from "./context";
import { addItem, changeItem, openOrder, openOrderWithItem, record } from "./orders";
import { assertEnteredPrice, assertMayEnterPrice } from "./price-entry";
import { registerModeOf } from "./register-mode";

/**
 * The retail register's orders (ADR 0038): on the `retail` channel with no table, items found by
 * code or name, prices keyed in at the till, and lines without a product (custom amounts).
 */

/** How a new order opens: the retail register's, or the restaurant register's channel and table. */
export type Opening = { channel: SalesChannel; tableNumber?: string; tableId?: string };

export const RETAIL_OPENING: Opening = { channel: "retail" };

/** The most characters a custom line's description keeps (as a product's name). */
export const CUSTOM_NAME_MAX = 100;

export function openRetailOrder(ctx: PosContext, staffId: string): Promise<Order> {
  return openOrder(ctx, staffId, RETAIL_OPENING);
}

export type CustomLine = {
  /** What the cashier typed; empty uses `defaultName`. */
  name?: string;
  /** "Custom amount" in the register's language, from the screen. */
  defaultName: string;
  /** The price of one, in the order's pricing mode. */
  amount: Money;
  taxCode: string;
  quantity?: number;
};

/** The line's description as recorded: trimmed and cut to a product name's length. */
export function customLineName(line: Pick<CustomLine, "name" | "defaultName">): string {
  const typed = line.name?.trim() ?? "";
  return (typed === "" ? line.defaultName : typed).slice(0, CUSTOM_NAME_MAX);
}

async function checkCustomLine(ctx: PosContext, staffId: string, line: CustomLine): Promise<void> {
  await assertCanSell(ctx, staffId);
  assertEnteredPrice(line.amount);
  if (!ctx.pack.taxCodes.some((code) => code.code === line.taxCode)) {
    throw new Error(`Tax code ${line.taxCode} is not in the ${ctx.pack.name} pack`);
  }
  const quantity = line.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError("Quantity is 1 or more");
  await assertMayEnterPrice(ctx, staffId);
}

/**
 * Adds a line with no product: the reserved product id `custom`, the price and tax code the
 * cashier chose, and service charge as a new product on this register would have it. It never
 * goes to the kitchen (`unsentKitchenLines` leaves custom lines out).
 */
export async function addCustomLine(
  ctx: PosContext,
  staffId: string,
  orderId: string,
  line: CustomLine,
): Promise<Order> {
  await checkCustomLine(ctx, staffId, line);
  const [outlet, mode] = await Promise.all([currentOutlet(ctx), registerModeOf(ctx)]);
  return record(ctx, staffId, orderId, "order.item_added", {
    lineId: newId(),
    productId: CUSTOM_PRODUCT_ID,
    name: customLineName(line),
    unitPrice: line.amount,
    quantity: line.quantity ?? 1,
    modifiers: [],
    tax: sharedTaxSnapshotFor(ctx.pack, outlet, { taxCode: line.taxCode }),
    serviceCharge: newProductDefaults(ctx.pack, mode).serviceCharge,
    priceEntered: true,
  });
}

/** Opens an order with a custom line, checking first so a refusal leaves no empty order. */
export async function openOrderWithCustomLine(
  ctx: PosContext,
  staffId: string,
  opening: Opening,
  line: CustomLine,
): Promise<Order> {
  await checkCustomLine(ctx, staffId, line);
  const opened = await openOrder(ctx, staffId, opening);
  return addCustomLine(ctx, staffId, opened.id, line);
}

export type ScanResult =
  /** Added: a new line, or one more on the product's last plain line. */
  | { kind: "added"; order: Order; opened: boolean }
  /** An open-price product: ask for the price, then add it as an ordinary item. */
  | { kind: "askPrice"; product: Product; quantity: number }
  /** It has an option group that needs a choice: open the item sheet, with `quantity` set. */
  | { kind: "choose"; product: Product; quantity: number }
  /** Sold by weight or length (ADR 0039): open the weight sheet (then the item sheet if needed). */
  | { kind: "askWeight"; product: Product }
  /**
   * A quantity was typed first ("3*", the Qty pad) for an item sold by weight or a scale label:
   * refused, nothing added. A weight is weighed, never multiplied; reading "3" as 3 kg would let
   * a slip at the till cost kilograms (M15b's recommendation, the till plan's Part B).
   */
  | { kind: "quantityRefused"; product: Product };

/**
 * The line a scan of `product` adds one to: its last line with nothing of its own (no options,
 * note, seat, discount, entered price or other seller), still unsent and at today's price.
 * None on a split bill, whose parts own their lines, and none for an item sold by weight or a
 * line from a scale label (ADR 0039): each weighing is its own line.
 */
export function lineToTopUp(order: Order, product: Product): OrderLine | undefined {
  if (order.split || product.unit) return undefined;
  const last = order.lines.findLast(
    (line) => line.productId === product.id && !line.voided && !line.moved,
  );
  if (!last) return undefined;
  const plain =
    last.modifiers.length === 0 &&
    !last.note &&
    last.seat === undefined &&
    !last.discount &&
    !last.priceEntered &&
    !last.soldBy &&
    !last.sentToKitchen &&
    !last.unit &&
    !last.scaleLabel &&
    last.unitPrice === product.price;
  return plain ? last : undefined;
}

/**
 * What a scan (or an exact code typed in the search) does with the product it found: adds one,
 * or one more on the same line when scanned again; asks for the price of an open-price product;
 * opens the item sheet when an option must be chosen; asks the weight of an item sold by weight
 * or length, before any option. With no order, opens one with `opening`.
 * `quantity` (whole, from `readQuantityPrefix` or the Qty pad) is added instead of one; an item
 * sold by weight takes its weight from the weight sheet, and a typed quantity for it is refused.
 */
export async function addScannedProduct(
  ctx: PosContext,
  staffId: string,
  order: Order | null,
  product: Product,
  opening: Opening,
  groups: readonly Pick<ModifierGroup, "id" | "minSelect">[],
  typed?: number,
): Promise<ScanResult> {
  if (product.unit) {
    return typed === undefined
      ? { kind: "askWeight", product }
      : { kind: "quantityRefused", product };
  }
  const quantity = typed ?? 1;
  if (product.openPrice) return { kind: "askPrice", product, quantity };
  const required = groups.some(
    (group) => group.minSelect > 0 && product.modifierGroupIds.includes(group.id),
  );
  if (required) return { kind: "choose", product, quantity };
  const choice = { product, modifiers: [], quantity };
  if (!order) {
    return {
      kind: "added",
      order: await openOrderWithItem(ctx, staffId, opening, choice),
      opened: true,
    };
  }
  const line = lineToTopUp(order, product);
  if (!line)
    return { kind: "added", order: await addItem(ctx, staffId, order.id, choice), opened: false };
  await assertCanSell(ctx, staffId);
  const next = await changeItem(ctx, staffId, order.id, {
    lineId: line.lineId,
    quantity: line.quantity + quantity,
  });
  return { kind: "added", order: next, opened: false };
}

/**
 * How the register's next order opens: on `retail` for a shop; otherwise a table chosen on the
 * floor plan, or the header's channel with the typed table number for dine-in.
 */
export function registerOpening(input: {
  retail: boolean;
  pendingTable: { tableId: string; name: string } | null;
  channel: SalesChannel;
  table: string;
}): Opening {
  if (input.retail) return RETAIL_OPENING;
  if (input.pendingTable) {
    const { name, tableId } = input.pendingTable;
    return { channel: "dine_in", tableNumber: name, tableId };
  }
  return { channel: input.channel, tableNumber: input.channel === "dine_in" ? input.table : "" };
}
