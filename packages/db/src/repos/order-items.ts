import {
  type CountryPack,
  type OrderModifier,
  type OrderOpened,
  type PricingMode,
  type SalesChannel,
  sen,
  serviceChargeRateFor,
  type TaxSnapshot,
} from "@openkedai/core";
import type { Modifier, Product } from "./catalog";
import type { Outlet } from "./outlet";

/**
 * What an order captures from the shop's settings and menu when it opens or gets an item. The
 * POS and the hub (accepting a QR order, ADR 0028) both build their events with these, so an
 * order looks the same whoever wrote it.
 */

export function pricingFor(outlet: Outlet, channel: SalesChannel): PricingMode {
  return outlet.channelPricing[channel] ?? outlet.pricing;
}

/** The `order.opened` payload for a channel and, optionally, a table. */
export function orderOpenedPayload(
  outlet: Outlet,
  {
    channel,
    tableNumber,
    tableId,
  }: { channel: SalesChannel; tableNumber?: string; tableId?: string },
): OrderOpened {
  const name = tableNumber?.trim();
  return {
    channel,
    ...(name && { tableNumber: name }),
    ...(name && tableId && { tableId }),
    pricing: pricingFor(outlet, channel),
    serviceChargeBasisPoints: serviceChargeRateFor(channel, {
      rateBasisPoints: outlet.serviceChargeBasisPoints,
      channels: outlet.serviceChargeChannels,
    }),
    serviceChargeBase: outlet.serviceChargeBase,
  };
}

/**
 * The tax code an item is sold under: the product's (or a custom amount's chosen code), or the
 * pack's code for unregistered outlets.
 */
export function taxSnapshotFor(
  pack: CountryPack,
  outlet: Pick<Outlet, "taxRegistrationNumber">,
  product: Pick<Product, "taxCode">,
): TaxSnapshot {
  const code = outlet.taxRegistrationNumber ? product.taxCode : pack.unregisteredTaxCode;
  const taxCode = pack.taxCodes.find((candidate) => candidate.code === code);
  if (!taxCode) throw new Error(`Tax code ${code} is not in the ${pack.name} pack`);
  return { code: taxCode.code, kind: taxCode.kind, rateBasisPoints: taxCode.rateBasisPoints };
}

export function toOrderModifiers(
  modifiers: readonly Pick<Modifier, "id" | "name" | "price" | "per">[],
): OrderModifier[] {
  return modifiers.map((modifier) => ({
    modifierId: modifier.id,
    name: modifier.name,
    price: sen(modifier.price),
    ...(modifier.per === "line" && { per: "line" as const }),
  }));
}
