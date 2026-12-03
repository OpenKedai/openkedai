/**
 * The shop for the docs screenshots: Kedai Runcit Maju, a made-up kedai runcit with a shop's
 * register (ADR 0038), prices with tax included, and forty goods with SKUs and barcodes imported
 * from a CSV file, as an owner would. Barcodes are in GS1's company-internal range (040–049),
 * which never matches a real product.
 */
import type { SetTime } from "./cafe.ts";
import { type Office, officeClient } from "./office.ts";
import { STOCK, stageStock, WEIGHED } from "./retail-stock.ts";
import { SETUP_CODE } from "./stage.ts";

export const RETAIL_OWNER = {
  email: "ahseng@example.my",
  password: "kicap-manis-1",
  pin: "1234",
};

/** An EAN-13: twelve digits and their GS1 check digit. */
export function ean13(twelve: string): string {
  const sum = [...twelve].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return `${twelve}${(10 - (sum % 10)) % 10}`;
}

/** The shop's goods: name, category, price, SKU; each gets the next barcode. */
export const GOODS: [string, string, string, string][] = [
  ["Air Mineral 500ml", "Minuman", "1.20", "AIR-500"],
  ["Air Mineral 1.5L", "Minuman", "2.20", "AIR-1500"],
  ["Milo Tin 1kg", "Minuman", "18.90", "MILO-1KG"],
  ["Milo Kotak 200ml", "Minuman", "2.40", "MILO-200"],
  ["Teh Uncang 100", "Minuman", "8.50", "TEH-100"],
  ["Kopi 3 dalam 1 (15)", "Minuman", "11.90", "KOPI-3IN1"],
  ["Susu Pekat Manis", "Minuman", "3.80", "SUSU-PKT"],
  ["Jus Oren 1L", "Minuman", "6.90", "JUS-OREN"],
  ["Biskut Kelapa 200g", "Biskut", "3.50", "BSK-KLP"],
  ["Biskut Krim Cracker", "Biskut", "4.20", "BSK-KRIM"],
  ["Biskut Coklat 150g", "Biskut", "3.90", "BSK-CKL"],
  ["Kerepek Pisang", "Biskut", "2.50", "KRP-PSG"],
  ["Roti Putih", "Roti", "3.40", "ROTI-PTH"],
  ["Roti Gandum", "Roti", "4.10", "ROTI-GDM"],
  ["Bun Kaya", "Roti", "1.50", "BUN-KAYA"],
  ["Gula Pasir 1kg", "Barang runcit", "2.90", "GULA-1KG"],
  ["Tepung Gandum 1kg", "Barang runcit", "2.70", "TPG-1KG"],
  ["Beras Wangi 5kg", "Barang runcit", "26.90", "BERAS-5KG"],
  ["Minyak Masak 2kg", "Barang runcit", "13.50", "MYK-2KG"],
  ["Kicap Manis 345ml", "Barang runcit", "3.60", "KICAP-M"],
  ["Sos Cili 340g", "Barang runcit", "3.30", "SOS-CILI"],
  ["Mi Segera (5 bungkus)", "Barang runcit", "5.99", "MI-5"],
  ["Sardin Tin 425g", "Barang runcit", "6.20", "SARDIN"],
  ["Telur Gred A (10)", "Barang runcit", "5.50", "TELUR-10"],
  ["Ubat Gigi 150g", "Rumah", "5.90", "UBAT-GIGI"],
  ["Sabun Mandi", "Rumah", "2.80", "SABUN"],
  ["Tisu Kotak", "Rumah", "3.20", "TISU"],
  ["Sabun Basuh 1kg", "Rumah", "9.90", "SBN-BSH"],
];

/**
 * The CSV the owner imports: every good (most tracking stock, with what's on the shelf, a low
 * level and a cost), one item priced at the till, and goods sold by weight (ADR 0039, 0040).
 */
export function goodsCsv(): string {
  const rows = GOODS.map(([name, category, price, sku], index) => {
    const code = ean13(`04010000${String(index + 1).padStart(4, "0")}`);
    const stock = STOCK[name];
    const stocked = stock ? `yes,${stock.low},${stock.onHand},${stock.cost}` : "no,,,";
    return `${name},${category},${price},NT,${sku},${code},no,${stocked},,,`;
  });
  rows.push("Sayur-sayuran,Barang runcit,,NT,SAYUR,,yes,no,,,,,,");
  for (const item of WEIGHED) {
    rows.push(
      `${item.name},${item.category},${item.price},NT,${item.sku},,no,yes,${item.low},${item.onHand},${item.cost},kg,${item.tare},${item.scaleCode}`,
    );
  }
  const header =
    "name,category,price,tax_code,sku,barcodes,open_price,track_stock,low_stock,stock,cost,unit,tare,scale_code";
  return `${header}\r\n${rows.join("\r\n")}\r\n`;
}

export async function stageRetail(hubUrl: string, setTime: SetTime): Promise<Office> {
  await setTime("08:00");
  const office = officeClient(hubUrl);
  await office("POST", "/api/setup", {
    setupCode: SETUP_CODE,
    shop: {
      name: "Kedai Runcit Maju",
      address: "8 Jalan Pasar, 41000 Klang",
      phone: "03-3344 5566",
      taxRegistrationNumber: null,
      pricing: "inclusive",
      serviceChargeBasisPoints: 0,
    },
    owner: {
      name: "Ah Seng",
      pin: RETAIL_OWNER.pin,
      email: RETAIL_OWNER.email,
      password: RETAIL_OWNER.password,
    },
    sampleMenu: false,
  });
  await office("PATCH", "/api/admin/outlet", { registerMode: "retail" });
  await office("POST", "/api/admin/staff", { name: "Farah", role: "cashier", pin: "5678" });
  const csv = goodsCsv();
  const preview = await office<{ fingerprint: string }>(
    "POST",
    "/api/admin/products/import/preview",
    { csv },
  );
  await office("POST", "/api/admin/products/import", { csv, fingerprint: preview.fingerprint });
  await stageStock(office, setTime);
  await setTime("11:44");
  return office;
}
