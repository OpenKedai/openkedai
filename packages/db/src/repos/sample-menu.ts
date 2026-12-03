import type { RegisterMode } from "@openkedai/core";
import type { SqliteDatabase } from "../event-store/drizzle";
import { saveCategory, saveModifierGroup, saveProduct } from "./catalog";
import type { Scope } from "./scope";

/**
 * A small sample menu so a new install can sell straight away: a Malaysian café's, or a shop's
 * goods for a retail register (ADR 0038). Prices in sen; owners edit or remove everything in
 * Settings → Menu or the back office. Used by the POS app's setup and the back office's setup
 * wizard.
 */
export async function seedSampleMenu(
  db: SqliteDatabase,
  scope: Scope,
  mode: RegisterMode = "restaurant",
): Promise<void> {
  if (mode === "retail") return seedRetailGoods(db, scope);
  return seedCafeMenu(db, scope);
}

/**
 * Barcodes of the retail sample goods: EAN-13 codes from GS1's company-internal range
 * (040–049), which never clash with a real product's code.
 */
export const SAMPLE_BARCODES = [
  "0400000000015",
  "0400000000022",
  "0400000000039",
  "0400000000046",
] as const;

async function seedRetailGoods(db: SqliteDatabase, scope: Scope): Promise<void> {
  const goods = await saveCategory(db, scope, { name: "Barangan", color: "#0EA5E9", sortOrder: 1 });
  const items: [string, number, string, string][] = [
    ["Air Mineral 500ml", 180, SAMPLE_BARCODES[0], "AIR-500"],
    ["Biskut Kelapa", 450, SAMPLE_BARCODES[1], "BSK-KLP"],
    ["Mi Segera (5 bungkus)", 599, SAMPLE_BARCODES[2], "MI-5"],
    ["Gula Pasir 1kg", 290, SAMPLE_BARCODES[3], "GULA-1KG"],
  ];
  const retail = { taxCode: "NT", serviceCharge: false, sendToKitchen: false };
  for (const [index, [name, price, barcode, sku]] of items.entries()) {
    await saveProduct(db, scope, {
      categoryId: goods,
      name,
      price,
      ...retail,
      sku,
      barcodes: [barcode],
      sortOrder: index,
    });
  }
  await saveProduct(db, scope, {
    categoryId: goods,
    name: "Sayur-sayuran",
    price: 0,
    ...retail,
    openPrice: true,
    sortOrder: items.length,
  });
  // Sold by weight (ADR 0039), with the scale's item code, so a weighed sale can be tried.
  await saveProduct(db, scope, {
    categoryId: goods,
    name: "Bananas",
    price: 590,
    ...retail,
    unit: "kg",
    scaleCode: 101,
    sortOrder: items.length + 1,
  });
}

async function seedCafeMenu(db: SqliteDatabase, scope: Scope): Promise<void> {
  const sugar = await saveModifierGroup(db, scope, {
    name: "Sugar",
    sortOrder: 1,
    modifiers: [
      { name: "Normal", price: 0 },
      { name: "Kurang manis", price: 0 },
      { name: "Kosong", price: 0 },
    ],
  });
  const temperature = await saveModifierGroup(db, scope, {
    name: "Hot or iced",
    minSelect: 1,
    sortOrder: 2,
    modifiers: [
      { name: "Panas", price: 0 },
      { name: "Ais", price: 50 },
    ],
  });
  const addOns = await saveModifierGroup(db, scope, {
    name: "Add-ons",
    maxSelect: 3,
    sortOrder: 3,
    modifiers: [
      { name: "Telur mata", price: 150 },
      { name: "Ayam goreng", price: 500 },
      { name: "Extra sambal", price: 50 },
    ],
  });

  const food = await saveCategory(db, scope, { name: "Makanan", color: "#F59E0B", sortOrder: 1 });
  const drinks = await saveCategory(db, scope, { name: "Minuman", color: "#10B981", sortOrder: 2 });
  const others = await saveCategory(db, scope, {
    name: "Lain-lain",
    color: "#6366F1",
    sortOrder: 3,
  });

  const items: [
    string | null,
    string,
    number,
    string,
    string[],
    Partial<{ serviceCharge: boolean; sendToKitchen: boolean }>?,
  ][] = [
    [food, "Nasi Lemak", 1290, "SR6", [addOns]],
    [food, "Mee Goreng Mamak", 1050, "SR6", [addOns]],
    [food, "Nasi Ayam", 1000, "SR6", [addOns]],
    [food, "Roti Canai", 250, "SR6", [addOns]],
    [drinks, "Teh Tarik", 320, "SR6", [temperature, sugar]],
    [drinks, "Kopi O", 220, "SR6", [temperature, sugar]],
    [drinks, "Milo", 450, "SR6", [temperature, sugar]],
    [drinks, "Canned drink", 250, "SR8", [], { sendToKitchen: false }],
    [others, "Takeaway packaging", 50, "SR6", [], { serviceCharge: false, sendToKitchen: false }],
  ];
  for (const [
    index,
    [categoryId, name, price, taxCode, modifierGroupIds, options],
  ] of items.entries()) {
    await saveProduct(db, scope, {
      categoryId,
      name,
      price,
      taxCode,
      modifierGroupIds,
      sortOrder: index,
      ...options,
    });
  }
}
