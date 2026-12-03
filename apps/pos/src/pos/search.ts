import {
  type CodeProblem,
  normalizeCode,
  readScaleLabel,
  type ScaleLabel,
  type ScaleRule,
  skuKey,
} from "@openkedai/core";
import { type Product, variantGroups } from "@openkedai/db";

/**
 * Finding products on the device, in memory (ADR 0038): by barcode or SKU through a code index,
 * and by name through folded names. Built once per catalog; thousands of products need no
 * database index.
 */

type Entry = {
  product: Product;
  /** The name in lower case, without accents, punctuation as spaces. */
  folded: string;
  words: string[];
  /** Chinese names have no spaces: their query words match anywhere. */
  han: boolean;
};

export type ProductIndex = {
  /** Normalised barcode → product. */
  barcodes: Map<string, Product>;
  /** Upper-case SKU → product. */
  skus: Map<string, Product>;
  /** A scale's item code (PLU) → product (ADR 0039). */
  scaleCodes: Map<number, Product>;
  /** In the menu's own order; parents with variants left out (their variants are found). */
  entries: Entry[];
  /** A parent's id → its active variants, in till order (ADR 0040). */
  variants: Map<string, Product[]>;
};

export const SEARCH_LIMIT = 50;

const HAN = /\p{Script=Han}/u;

/** Lower case, accents dropped (é → e), anything but letters and digits as a space. */
export function foldText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function buildProductIndex(products: readonly Product[]): ProductIndex {
  const barcodes = new Map<string, Product>();
  const skus = new Map<string, Product>();
  const scaleCodes = new Map<number, Product>();
  const entries: Entry[] = [];
  const variants = variantGroups(products);
  for (const product of products) {
    // The first product keeps a code two offline devices both gave out (the hub settles it).
    for (const code of product.barcodes) if (!barcodes.has(code)) barcodes.set(code, product);
    if (product.sku) {
      const key = skuKey(product.sku);
      if (!skus.has(key)) skus.set(key, product);
    }
    if (product.scaleCode && !scaleCodes.has(product.scaleCode)) {
      scaleCodes.set(product.scaleCode, product);
    }
    // A parent with variants isn't sold itself: a search finds its variants; its code opens them.
    if (variants.has(product.id)) continue;
    const folded = foldText(product.name);
    entries.push({ product, folded, words: folded.split(" "), han: HAN.test(product.name) });
  }
  return { barcodes, skus, scaleCodes, entries, variants };
}

export type CodeLookup =
  | { kind: "product"; product: Product }
  /** A well-formed code no product has. */
  | { kind: "unknown"; code: string }
  /** Not a code at all (a bad check digit, a character a code can't have). */
  | { kind: "invalid"; reason: CodeProblem }
  /** A scale label (ADR 0039) whose item code is a product's scale code. */
  | { kind: "scale"; product: Product; label: ScaleLabel }
  /** A scale label by the outlet's rules, but no product has its item code. */
  | { kind: "scaleUnknown"; code: string; itemCode: number }
  /** A weight label for a product sold by the piece. */
  | { kind: "scaleMismatch"; product: Product; label: ScaleLabel };

/**
 * A scanned or typed code: the normalised barcode first (a UPC-A finds the EAN-13 stored with a
 * zero), then the SKU without regard to case, then the outlet's scale label rules (ADR 0039), so
 * a shop's own code starting with 2 still finds its product first.
 */
export function lookupCode(
  index: ProductIndex,
  raw: string,
  rules: readonly ScaleRule[] = [],
): CodeLookup {
  const normalized = normalizeCode(raw);
  if (normalized.ok) {
    const product = index.barcodes.get(normalized.code);
    if (product) return { kind: "product", product };
  }
  const sku = raw.trim();
  const bySku = sku ? index.skus.get(skuKey(sku)) : undefined;
  if (bySku) return { kind: "product", product: bySku };
  const label = normalized.ok ? readScaleLabel(normalized.code, rules) : null;
  if (label) return scaleLookup(index, label);
  return normalized.ok
    ? { kind: "unknown", code: normalized.code }
    : { kind: "invalid", reason: normalized.reason };
}

function scaleLookup(index: ProductIndex, label: ScaleLabel): CodeLookup {
  const product = index.scaleCodes.get(label.itemCode);
  if (!product) return { kind: "scaleUnknown", code: label.code, itemCode: label.itemCode };
  if (label.embedded === "weight" && !product.unit) {
    return { kind: "scaleMismatch", product, label };
  }
  return { kind: "scale", product, label };
}

/**
 * Products for a search: an exact code first, then names starting with the query, then names
 * where every word of the query starts a word (or appears anywhere in a Chinese name), then names
 * containing every word; each group in the menu's order. Empty query, no results.
 */
export function searchProducts(
  index: ProductIndex,
  query: string,
  limit: number = SEARCH_LIMIT,
): Product[] {
  const folded = foldText(query);
  if (folded === "") return [];
  const exact = lookupCode(index, query);
  const first =
    exact.kind === "product" && !index.variants.has(exact.product.id) ? exact.product : null;
  const words = folded.split(" ");
  const starts: Product[] = [];
  const wordStarts: Product[] = [];
  const anywhere: Product[] = [];
  for (const entry of index.entries) {
    if (entry.product === first) continue;
    if (entry.folded.startsWith(folded)) {
      starts.push(entry.product);
      // Enough names that start with the query: nothing ranked lower can make the list.
      if (starts.length + (first ? 1 : 0) >= limit) break;
    } else if (words.every((word) => startsAWord(entry, word))) {
      wordStarts.push(entry.product);
    } else if (words.every((word) => entry.folded.includes(word))) {
      anywhere.push(entry.product);
    }
  }
  return [...(first ? [first] : []), ...starts, ...wordStarts, ...anywhere].slice(0, limit);
}

function startsAWord(entry: Entry, word: string): boolean {
  if (entry.han) return entry.folded.includes(word);
  return entry.words.some((candidate) => candidate.startsWith(word));
}
