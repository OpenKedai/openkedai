import { type CountryPack, parseMoney } from "@openkedai/core";

/**
 * Cells of other systems' files read without guessing (ADR 0038, product import). Money still
 * goes through core's `parseMoney`; this only takes off what isn't the amount.
 */

/** "RM 12.90", "MYR12.90", "$12.90", "12.90 RM" → "12.90". Anything else is left as it is. */
export function looseMoney(text: string): string {
  return text
    .trim()
    .replace(/^(?:rm|myr|s\$|us\$|\$|sgd|usd)\s*/i, "")
    .replace(/\s*(?:rm|myr)$/i, "")
    .trim();
}

/**
 * A cost read for the stock milestone, in sen, or null when it isn't a plain amount. Commas
 * follow the price's rules (`product-csv.ts`): a decimal mark where cells are separated by `;`
 * or tabs, else only grouping thousands (core's `parseMoney` refuses any other comma).
 */
export function looseMoneyValue(
  text: string,
  pack: CountryPack,
  decimalComma: boolean,
): number | null {
  let amount = looseMoney(text);
  if (decimalComma) amount = amount.replace(/^(\d+),(\d+)$/, "$1.$2");
  const money = parseMoney(amount, pack.currency.minorUnits);
  return money !== null && money >= 0 && Number.isSafeInteger(money) ? money : null;
}

/** A tax rate written "6", "6%" or "6.00" in basis points; undefined for anything else. */
export function looseRate(text: string): number | undefined {
  const match = /^(\d{1,2})(?:\.(\d{1,4}))?\s*%?$/.exec(text.trim());
  if (!match) return undefined;
  const fraction = (match[2] ?? "").padEnd(4, "0");
  if (Number(fraction.slice(2)) !== 0) return undefined;
  return Number(match[1]) * 100 + Number(fraction.slice(0, 2));
}

/**
 * The pack's tax code a file's tax means, only when it can mean one code: the code itself
 * (any case), or a rate only one standard-rated code has. A rate of 0 could be zero-rated,
 * exempt or not taxable, so it means none.
 */
export function taxCodeFor(
  pack: CountryPack,
  stated: { code: string } | { rate: number | undefined },
): string | undefined {
  if ("code" in stated) {
    const code = stated.code.trim().toLowerCase();
    return pack.taxCodes.find((tax) => tax.code.toLowerCase() === code)?.code;
  }
  const { rate } = stated;
  if (rate === undefined || rate <= 0) return undefined;
  const matches = pack.taxCodes.filter(
    (tax) => tax.kind === "standard" && tax.rateBasisPoints === rate,
  );
  return matches.length === 1 ? matches[0]?.code : undefined;
}

/**
 * Words for how an item is sold (ADR 0039), lower case, after spaces and dots are taken out:
 * the three units OpenKedai sells by, and "by the piece". Grams, pounds and boxes aren't here:
 * a quantity in another unit would change what the price means.
 */
const UNIT_WORDS: Record<string, "kg" | "l" | "m" | "each"> = {
  kg: "kg",
  kgs: "kg",
  kilo: "kg",
  kilogram: "kg",
  kilograms: "kg",
  kilogramme: "kg",
  perkg: "kg",
  公斤: "kg",
  千克: "kg",
  l: "l",
  litre: "l",
  litres: "l",
  liter: "l",
  liters: "l",
  ltr: "l",
  perl: "l",
  升: "l",
  公升: "l",
  m: "m",
  metre: "m",
  metres: "m",
  meter: "m",
  meters: "m",
  perm: "m",
  米: "m",
  公尺: "m",
  each: "each",
  ea: "each",
  piece: "each",
  pieces: "each",
  pc: "each",
  pcs: "each",
  unit: "each",
  units: "each",
  item: "each",
  biji: "each",
  keping: "each",
  seunit: "each",
  个: "each",
  件: "each",
  份: "each",
};

/** "Kilogram", "KG", "per kg", "公斤" → "kg"; "pcs", "biji", "个" → "each"; undefined otherwise. */
export function looseUnit(text: string): "kg" | "l" | "m" | "each" | undefined {
  const key = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s./()-]+/g, "");
  return UNIT_WORDS[key];
}
