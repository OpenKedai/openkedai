import type { CountryPack, RegisterMode } from "../country";

export type NewProductDefaults = {
  taxCode: string;
  serviceCharge: boolean;
  sendToKitchen: boolean;
};

/**
 * What a new product starts with, wherever it is made (ADR 0038): a restaurant's goes to the
 * kitchen and takes service charge; a shop's does neither. The tax code is the pack's data.
 */
export function newProductDefaults(pack: CountryPack, mode: RegisterMode): NewProductDefaults {
  const restaurant = mode === "restaurant";
  return {
    taxCode: pack.productDefaults[mode].taxCode,
    serviceCharge: restaurant,
    sendToKitchen: restaurant,
  };
}
