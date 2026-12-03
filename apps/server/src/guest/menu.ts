import { lineAmount, sen, sum } from "@openkedai/core";
import { type Catalog, type GuestRequestLine, isSellable, variantGroups } from "@openkedai/db";
import { GUEST_LIMITS, type GuestMenu, type GuestOrderRequest } from "@openkedai/sync";

/**
 * The menu as a guest sees it (ADR 0028): what's on sale, its prices and choices. Nothing
 * else from the catalog (no tax codes, kitchen routing or anything staff-only). Products sold at
 * a price entered at the till (ADR 0038) are left out: only staff can price them. A parent with
 * variants (ADR 0040) isn't sold itself: its variants are items of their own.
 */
export function guestMenuItems(
  catalog: Catalog,
): Pick<GuestMenu, "categories" | "products" | "modifierGroups"> {
  const categories = catalog.categories.map(({ id, name }) => ({ id, name }));
  const known = new Set(categories.map((category) => category.id));
  const groups = variantGroups(catalog.products);
  return {
    categories,
    products: catalog.products
      // Neither open price items nor ones sold by weight or length: a guest can't price or weigh.
      .filter((product) => !product.openPrice && !product.unit && isSellable(product, groups))
      .map(({ id, name, price, categoryId, modifierGroupIds }) => ({
        id,
        name,
        price,
        categoryId: categoryId && known.has(categoryId) ? categoryId : null,
        modifierGroupIds,
      })),
    modifierGroups: catalog.modifierGroups.map((group) => ({
      id: group.id,
      name: group.name,
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      modifiers: group.modifiers.map(({ id, name, price, per }) => ({ id, name, price, per })),
    })),
  };
}

/** Why a request can't be priced: an item is gone, or its choices don't fit the menu's rules. */
export type PricingProblem = "server.guest.unavailable" | "server.guest.choices";

/**
 * Prices a guest's request from the hub's own catalog: the phone sends only ids, quantities and
 * notes. Returns the lines as staff and the guest will see them, or what's wrong.
 */
export function priceRequest(
  catalog: Catalog,
  request: GuestOrderRequest,
): { lines: GuestRequestLine[]; total: number } | { problem: PricingProblem } {
  const products = new Map(catalog.products.map((product) => [product.id, product]));
  const groups = new Map(catalog.modifierGroups.map((group) => [group.id, group]));
  const variants = variantGroups(catalog.products);
  const lines: GuestRequestLine[] = [];
  for (const wanted of request.lines) {
    const product = products.get(wanted.productId);
    if (!product || product.openPrice || product.unit || !isSellable(product, variants)) {
      return { problem: "server.guest.unavailable" };
    }
    const modifierIds = new Set(wanted.modifierIds);
    if (modifierIds.size !== wanted.modifierIds.length) return { problem: "server.guest.choices" };
    const modifiers: GuestRequestLine["modifiers"] = [];
    let matched = 0;
    for (const groupId of product.modifierGroupIds) {
      const group = groups.get(groupId);
      if (!group) continue;
      const picked = group.modifiers.filter((modifier) => modifierIds.has(modifier.id));
      if (picked.length < group.minSelect || picked.length > group.maxSelect) {
        return { problem: "server.guest.choices" };
      }
      matched += picked.length;
      for (const { id, name, price, per } of picked) {
        modifiers.push({ modifierId: id, name, price, per });
      }
    }
    // A modifier that isn't in one of the product's groups.
    if (matched !== modifierIds.size) return { problem: "server.guest.choices" };
    const note = cleanNote(wanted.note ?? "");
    const amount = lineAmount({
      id: product.id,
      unitPrice: sen(product.price),
      quantity: wanted.quantity,
      modifiers: modifiers.map(({ price, per }) => ({ price: sen(price), per })),
      taxCode: product.taxCode,
    });
    lines.push({
      productId: product.id,
      name: product.name,
      unitPrice: product.price,
      quantity: wanted.quantity,
      modifiers,
      ...(note && { note }),
      amount,
    });
  }
  return { lines, total: sum(lines.map((line) => sen(line.amount))) };
}

/**
 * Control characters can drive an ESC/POS printer (cut, drawer, code pages), and direction
 * overrides can disguise text on screen: both go. Line breaks become spaces, runs of spaces one,
 * and the note is cut to the limit.
 */
const CONTROL = /[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

export function cleanNote(text: string): string {
  const clean = text.replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  return [...clean].slice(0, GUEST_LIMITS.note).join("").trim();
}
