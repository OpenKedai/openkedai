/**
 * The shop's stock for the docs screenshots (ADR 0040), and its goods sold by weight (ADR 0039):
 * what each good has on the shelf in the imported CSV, then a morning's stock work through the
 * back office's own routes, at the time of day it would happen: a delivery received, an
 * adjustment, flip-flops made into sizes and counted, and the scale's label rules.
 */
import type { SetTime } from "./cafe.ts";
import type { Office } from "./office.ts";

/** On hand, low level (in the item's unit) and cost (RM) of the goods that track stock. */
export const STOCK: Record<string, { onHand: string; low: string; cost: string }> = {
  "Air Mineral 500ml": { onHand: "48", low: "12", cost: "0.65" },
  "Air Mineral 1.5L": { onHand: "24", low: "6", cost: "1.30" },
  "Milo Tin 1kg": { onHand: "6", low: "4", cost: "16.20" },
  "Milo Kotak 200ml": { onHand: "40", low: "12", cost: "1.80" },
  "Teh Uncang 100": { onHand: "9", low: "3", cost: "6.40" },
  "Kopi 3 dalam 1 (15)": { onHand: "11", low: "4", cost: "9.10" },
  "Susu Pekat Manis": { onHand: "18", low: "6", cost: "2.90" },
  "Biskut Kelapa 200g": { onHand: "15", low: "5", cost: "2.40" },
  "Biskut Krim Cracker": { onHand: "12", low: "5", cost: "3.10" },
  "Roti Putih": { onHand: "8", low: "4", cost: "2.60" },
  "Roti Gandum": { onHand: "2", low: "3", cost: "3.20" },
  "Gula Pasir 1kg": { onHand: "3", low: "5", cost: "2.50" },
  "Tepung Gandum 1kg": { onHand: "10", low: "4", cost: "2.10" },
  "Beras Wangi 5kg": { onHand: "7", low: "3", cost: "22.50" },
  "Minyak Masak 2kg": { onHand: "6", low: "3", cost: "11.20" },
  "Kicap Manis 345ml": { onHand: "14", low: "4", cost: "2.70" },
  "Mi Segera (5 bungkus)": { onHand: "20", low: "6", cost: "4.60" },
  "Sardin Tin 425g": { onHand: "9", low: "4", cost: "4.90" },
  "Telur Gred A (10)": { onHand: "1", low: "5", cost: "4.30" },
  "Sabun Mandi": { onHand: "16", low: "4", cost: "1.90" },
};

/** Goods sold by the kilogram, with a scale code for the shop scale's labels. */
export const WEIGHED = [
  {
    name: "Pisang Berangan",
    category: "Buah",
    price: "5.90",
    sku: "PISANG",
    tare: "",
    scaleCode: "101",
    onHand: "12.500",
    low: "3",
    cost: "3.80",
  },
  {
    name: "Udang Putih",
    category: "Basah",
    price: "12.90",
    sku: "UDANG",
    tare: "0.015",
    scaleCode: "102",
    onHand: "4.250",
    low: "1",
    cost: "9.50",
  },
];

/** The flip-flops' sizes, made from their item as variants, and how many of each. */
const SIZES = [
  { label: "Saiz 7", sku: "SELIPAR-7", counted: 6 },
  { label: "Saiz 8", sku: "SELIPAR-8", counted: 4 },
  { label: "Saiz 9", sku: "SELIPAR-9", counted: 1 },
  { label: "Saiz 10", sku: "SELIPAR-10", counted: 3 },
];

type Menu = { products: { id: string; name: string; sku: string | null }[] };

export async function stageStock(office: Office, setTime: SetTime): Promise<void> {
  const ids = async () => {
    const menu = await office<Menu>("GET", "/api/admin/menu");
    return (name: string) => {
      const id = menu.products.find((product) => product.name === name)?.id;
      if (!id) throw new Error(`No item called ${name}`);
      return id;
    };
  };
  let id = await ids();
  const pieces = (count: number) => count * 1000;

  // The scale prints weight labels starting 22 and price labels starting 21.
  await office("PATCH", "/api/admin/outlet", {
    scaleBarcodes: [
      { prefix: "21", embedded: "price", layout: "PPIIIIIVVVVVC", decimals: 2 },
      { prefix: "22", embedded: "weight", layout: "PPIIIIIVVVVVC", decimals: 3 },
    ],
  });

  // Flip-flops in four sizes, each counted on the shelf.
  await setTime("08:20");
  const csv =
    "name,category,price,tax_code,sku,track_stock,low_stock\r\nSelipar Jepun,Rumah,6.90,NT,SELIPAR,yes,2\r\n";
  const preview = await office<{ fingerprint: string }>(
    "POST",
    "/api/admin/products/import/preview",
    { csv },
  );
  await office("POST", "/api/admin/products/import", { csv, fingerprint: preview.fingerprint });
  id = await ids();
  await office("POST", `/api/admin/products/${id("Selipar Jepun")}/variants`, {
    variants: SIZES.map(({ label, sku }) => ({ label, sku })),
  });
  id = await ids();
  await office("POST", "/api/admin/stock/counts", {
    lines: SIZES.map(({ label, counted }) => ({
      productId: id(`Selipar Jepun ${label}`),
      counted: pieces(counted),
    })),
    note: "Selipar baru",
  });

  // The morning's delivery.
  await setTime("09:05");
  await office("POST", "/api/admin/stock/receive", {
    lines: [
      { productId: id("Milo Tin 1kg"), quantity: pieces(12), cost: 1590 },
      { productId: id("Milo Kotak 200ml"), quantity: pieces(24), cost: 175 },
      { productId: id("Susu Pekat Manis"), quantity: pieces(12) },
    ],
    supplier: "Borong Maju Klang",
    reference: "DO-26113",
  });

  // Eggs broken in the delivery: the shelf goes below zero until the next count.
  await setTime("09:40");
  await office("POST", "/api/admin/stock/adjust", {
    lines: [{ productId: id("Telur Gred A (10)"), delta: -pieces(2) }],
    reason: "damaged",
    note: "Pecah semasa penghantaran",
  });
  await setTime("10:15");
  await office("POST", "/api/admin/stock/adjust", {
    lines: [{ productId: id("Milo Tin 1kg"), delta: -pieces(1) }],
    reason: "used",
    note: "Untuk dapur",
  });
}
