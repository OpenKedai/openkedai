import type { Product } from "@openkedai/db";
import { describe, expect, it } from "vitest";
import { buildProductIndex, foldText, lookupCode, SEARCH_LIMIT, searchProducts } from "./search";

let sequence = 0;
function product(name: string, extra: Partial<Product> = {}): Product {
  sequence += 1;
  return {
    id: `p${sequence}`,
    tenantId: "t",
    outletId: "o",
    categoryId: null,
    name,
    price: 100,
    taxCode: "NT",
    serviceCharge: false,
    sendToKitchen: false,
    sortOrder: sequence,
    sku: null,
    openPrice: false,
    version: 1,
    updatedAt: "2026-12-01T00:00:00.000Z",
    archivedAt: null,
    modifierGroupIds: [],
    barcodes: [],
    ...extra,
  } as Product;
}

const names = (found: Product[]) => found.map((p) => p.name);

describe("product search", () => {
  const milo = product("Milo 1kg", { sku: "MILO-1KG", barcodes: ["9556001234568"] });
  const miloTin = product("Tin Milo 400g");
  const mineral = product("Air Mineral 500ml", { barcodes: ["0036000291452"] });
  const kopi = product("Kopi-O Kaw");
  const cafe = product("Café Latte");
  const white = product("白咖啡 3合1");
  const coffee = product("咖啡粉 1公斤");
  const smile = product("Smilo biscuits");
  const index = buildProductIndex([milo, miloTin, mineral, kopi, cafe, white, coffee, smile]);

  it("folds case, accents and punctuation", () => {
    expect(foldText("  Café-LATTE! ")).toBe("cafe latte");
    expect(foldText("Kopi-O")).toBe("kopi o");
    expect(foldText("白咖啡")).toBe("白咖啡");
  });

  it("ranks names that start with the query, then a word, then anywhere", () => {
    expect(names(searchProducts(index, "milo"))).toEqual([
      "Milo 1kg",
      "Tin Milo 400g",
      "Smilo biscuits",
    ]);
    expect(names(searchProducts(index, "MI"))).toEqual([
      "Milo 1kg",
      "Tin Milo 400g",
      "Air Mineral 500ml",
      "Smilo biscuits",
    ]);
    expect(names(searchProducts(index, "kopi o"))).toEqual(["Kopi-O Kaw"]);
    expect(names(searchProducts(index, "cafe"))).toEqual(["Café Latte"]);
    expect(names(searchProducts(index, "latte café"))).toEqual(["Café Latte"]);
    expect(names(searchProducts(index, "nothing"))).toEqual([]);
    expect(searchProducts(index, "  ")).toEqual([]);
  });

  it("finds Chinese names anywhere in the name", () => {
    expect(names(searchProducts(index, "咖啡"))).toEqual(["咖啡粉 1公斤", "白咖啡 3合1"]);
    expect(names(searchProducts(index, "白咖啡"))).toEqual(["白咖啡 3合1"]);
  });

  it("puts an exact barcode or SKU first", () => {
    expect(names(searchProducts(index, "9556001234568"))).toEqual(["Milo 1kg"]);
    expect(names(searchProducts(index, "036000291452"))).toEqual(["Air Mineral 500ml"]);
    expect(names(searchProducts(index, "milo-1kg"))).toEqual(["Milo 1kg"]);
  });

  it("stops at the limit", () => {
    const many = buildProductIndex(Array.from({ length: 80 }, (_, i) => product(`Gula ${i}`)));
    expect(searchProducts(many, "gula")).toHaveLength(SEARCH_LIMIT);
    expect(searchProducts(many, "gula", 5)).toHaveLength(5);
    // "Gula 7" and "Gula 70"–"Gula 79" start with the query; "Gula 17"… contain both words.
    const sevens = names(searchProducts(many, "gula 7"));
    expect(sevens.slice(0, 11)).toEqual([
      "Gula 7",
      ...Array.from({ length: 10 }, (_, i) => `Gula 7${i}`),
    ]);
    expect(sevens.slice(11)).toEqual([
      "Gula 17",
      "Gula 27",
      "Gula 37",
      "Gula 47",
      "Gula 57",
      "Gula 67",
    ]);
  });
});

describe("code lookup", () => {
  const water = product("Air", { barcodes: ["0036000291452"], sku: "AIR-500" });
  const index = buildProductIndex([water, product("Other", { barcodes: ["0036000291452"] })]);

  it("finds a barcode as scanned, a UPC-A by its EAN-13, and a SKU without case", () => {
    expect(lookupCode(index, "0036000291452")).toEqual({ kind: "product", product: water });
    expect(lookupCode(index, "036000291452")).toEqual({ kind: "product", product: water });
    expect(lookupCode(index, " air-500\n")).toEqual({ kind: "product", product: water });
  });

  it("tells an unknown code from one that isn't a code", () => {
    expect(lookupCode(index, "4006381333931")).toEqual({ kind: "unknown", code: "4006381333931" });
    expect(lookupCode(index, "4006381333932")).toEqual({ kind: "invalid", reason: "checkDigit" });
    expect(lookupCode(index, "")).toEqual({ kind: "invalid", reason: "empty" });
    expect(lookupCode(index, "Milo 1kg")).toEqual({ kind: "unknown", code: "Milo1kg" });
  });
});

describe("search speed", () => {
  const WORDS = {
    en: ["Milk", "Bread", "Rice", "Sugar", "Coffee", "Tea", "Biscuits", "Noodles", "Soap", "Oil"],
    ms: ["Susu", "Roti", "Beras", "Gula", "Kopi", "Teh", "Biskut", "Mi", "Sabun", "Minyak"],
    zh: ["牛奶", "面包", "白米", "白糖", "咖啡", "茶叶", "饼干", "面条", "肥皂", "食油"],
  };
  const sizes = ["100g", "250g", "500g", "1kg", "2kg", "5 pek", "大包", "小包"];
  const brands = [
    "Gardenia",
    "Jasmine",
    "Ayam",
    "Nestlé",
    "Julie's",
    "Adabi",
    "Faiza",
    "Cap Kapal",
  ];

  function catalogOf(count: number): Product[] {
    const all: Product[] = [];
    const languages = Object.values(WORDS);
    for (let i = 0; i < count; i++) {
      const words = languages[i % 3] ?? WORDS.en;
      const name = `${brands[i % brands.length]} ${words[(i >> 2) % 10]} ${sizes[(i >> 4) % sizes.length]} ${i}`;
      const body = String(400_000_000_000 + i);
      all.push(product(name, { sku: `SKU-${i}`, barcodes: [body.padStart(12, "0")] }));
    }
    return all;
  }

  it("builds an index of 5,000 products and answers 20 queries quickly", () => {
    const products = catalogOf(5000);
    const built = performance.now();
    const index = buildProductIndex(products);
    const buildMs = performance.now() - built;
    const queries = [
      "m",
      "mi",
      "milk",
      "susu",
      "gula 1kg",
      "kopi",
      "咖啡",
      "面",
      "nestle",
      "julie",
      "cap kapal",
      "roti 500g",
      "sku-4999",
      "teh 2kg",
      "大包",
      "biskut",
      "ayam beras",
      "zzz",
      "oil 100g 12",
      "faiza",
    ];
    const times: number[] = [];
    for (const query of queries) {
      const started = performance.now();
      searchProducts(index, query);
      times.push(performance.now() - started);
    }
    const slowest = Math.max(...times);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    console.log(
      `search: index of 5,000 built in ${buildMs.toFixed(1)} ms; 20 queries mean ${mean.toFixed(2)} ms, slowest ${slowest.toFixed(2)} ms`,
    );
    // Generous limits for a shared CI machine; the plan's targets are 100 ms and 5 ms.
    expect(buildMs).toBeLessThan(500);
    expect(slowest).toBeLessThan(50);
    expect(names(searchProducts(index, "sku-4999"))[0]).toMatch(/ 4999$/);
    expect(searchProducts(index, "咖啡").length).toBe(SEARCH_LIMIT);
  });
});
