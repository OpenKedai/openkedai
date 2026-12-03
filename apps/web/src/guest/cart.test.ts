import { describe, expect, it } from "vitest";
import {
  addToCart,
  type CartLine,
  cartCount,
  cartTotal,
  groupComplete,
  setQuantity,
  toRequest,
} from "./cart";

const teh: CartLine = {
  productId: "teh",
  name: "Teh Tarik",
  price: 320,
  modifiers: [{ id: "ais", name: "Ais", price: 50, per: "unit" }],
  quantity: 1,
  note: "",
};

describe("a guest's cart", () => {
  it("merges the same item and choices, and adds up with core", () => {
    let cart = addToCart([], teh, 20);
    cart = addToCart(cart, { ...teh, quantity: 2 }, 20);
    cart = addToCart(cart, { ...teh, note: "less sweet" }, 20);
    expect(cart.map((line) => line.quantity)).toEqual([3, 1]);
    expect(cartCount(cart)).toBe(4);
    expect(cartTotal(cart)).toBe(4 * 370);
    expect(addToCart(cart, { ...teh, quantity: 20 }, 20)[0]?.quantity).toBe(20);
    cart = setQuantity(cart, 0, 0);
    expect(cart).toHaveLength(1);
    expect(toRequest(cart)).toEqual({
      lines: [{ productId: "teh", modifierIds: ["ais"], quantity: 1, note: "less sweet" }],
    });
  });

  it("checks a group's picks against its rules", () => {
    const group = {
      id: "g",
      name: "Hot or iced",
      minSelect: 1,
      maxSelect: 1,
      modifiers: [
        { id: "hot", name: "Panas", price: 0, per: "unit" as const },
        { id: "ais", name: "Ais", price: 50, per: "unit" as const },
      ],
    };
    expect(groupComplete(group, [])).toBe(false);
    expect(groupComplete(group, ["ais"])).toBe(true);
    expect(groupComplete(group, ["ais", "hot"])).toBe(false);
  });
});
