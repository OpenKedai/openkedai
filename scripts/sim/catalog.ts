/**
 * A generated product list for measuring big catalogs (ADR 0038): names in English, Malay and
 * Chinese, a SKU and an in-store EAN-13 each (GS1's company-internal range 040–049).
 */
import { gs1CheckDigit } from "@openkedai/core";

const NAMES = [
  "Mineral water 500ml",
  "Air mineral 1.5L",
  "矿泉水",
  "Biskut kelapa",
  "Instant noodles 5-pack",
  "白米 5kg",
  "Kicap manis",
  "Teh uncang 100",
  "鸡蛋 10粒",
  "Sabun mandi",
];

/** `count` products as a CSV in the import's columns. */
export function generatedProductsCsv(count: number): string {
  const rows = Array.from({ length: count }, (_, index) => {
    const digits = `0405${String(index).padStart(8, "0")}`;
    const code = `${digits}${gs1CheckDigit(digits)}`;
    const name = `${NAMES[index % NAMES.length]} ${index + 1}`;
    const price = `${1 + (index % 60)}.${String((index * 7) % 100).padStart(2, "0")}`;
    return `${name},Aisle ${1 + (index % 40)},${price},NT,SKU-${String(index + 1).padStart(5, "0")},${code}`;
  });
  return `name,category,price,tax_code,sku,barcodes\r\n${rows.join("\r\n")}\r\n`;
}
