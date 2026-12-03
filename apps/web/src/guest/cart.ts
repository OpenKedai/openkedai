import { lineAmount, type Money, sen, sum } from "@openkedai/core";
import type { GuestMenu, GuestOrderRequest } from "@openkedai/sync";

/** One line of a guest's order before it is sent (ADR 0028). */
export type CartLine = {
  productId: string;
  name: string;
  /** Integer sen, as on the menu. */
  price: number;
  modifiers: { id: string; name: string; price: number; per: "unit" | "line" }[];
  quantity: number;
  note: string;
};

/** A line's identity: the same item with the same choices and note is one line. */
export const cartKey = (line: CartLine) =>
  [line.productId, ...line.modifiers.map((m) => m.id), line.note].join("\n");

const sameLine = (a: CartLine, b: CartLine) => cartKey(a) === cartKey(b);

export function addToCart(
  cart: readonly CartLine[],
  line: CartLine,
  maxQuantity: number,
): CartLine[] {
  const existing = cart.find((candidate) => sameLine(candidate, line));
  if (!existing) return [...cart, line];
  return cart.map((candidate) =>
    candidate === existing
      ? { ...candidate, quantity: Math.min(maxQuantity, candidate.quantity + line.quantity) }
      : candidate,
  );
}

/** Changes a line's quantity; 0 removes it. */
export function setQuantity(
  cart: readonly CartLine[],
  index: number,
  quantity: number,
): CartLine[] {
  return quantity <= 0
    ? cart.filter((_, i) => i !== index)
    : cart.map((line, i) => (i === index ? { ...line, quantity } : line));
}

/** What a line comes to before tax and service charge, worked out by core. */
export function cartLineAmount(line: CartLine): Money {
  return lineAmount({
    id: line.productId,
    unitPrice: sen(line.price),
    quantity: line.quantity,
    modifiers: line.modifiers.map((modifier) => ({
      price: sen(modifier.price),
      per: modifier.per,
    })),
    taxCode: "",
  });
}

export function cartTotal(cart: readonly CartLine[]): Money {
  return sum(cart.map(cartLineAmount));
}

export function cartCount(cart: readonly CartLine[]): number {
  return cart.reduce((count, line) => count + line.quantity, 0);
}

/** What the phone sends: ids, quantities and notes only. The hub prices it. */
export function toRequest(cart: readonly CartLine[]): GuestOrderRequest {
  return {
    lines: cart.map((line) => ({
      productId: line.productId,
      modifierIds: line.modifiers.map((modifier) => modifier.id),
      quantity: line.quantity,
      ...(line.note.trim() && { note: line.note.trim() }),
    })),
  };
}

/** Whether a modifier group's picks fit its rules. */
export function groupComplete(
  group: GuestMenu["modifierGroups"][number],
  picked: readonly string[],
): boolean {
  const count = group.modifiers.filter((modifier) => picked.includes(modifier.id)).length;
  return count >= group.minSelect && count <= group.maxSelect;
}
