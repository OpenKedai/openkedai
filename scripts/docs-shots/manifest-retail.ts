/**
 * The screenshots taken in the shop (retail.ts): the shop's register, search, codes on an item
 * and the import preview. See manifest.ts for what each field means. The register's shot leaves
 * its sale open on the tablet, so it comes after the search, which would show it.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Shot } from "./manifest.ts";
import { officeGo } from "./manifest-steps.ts";
import { ean13, GOODS } from "./retail.ts";
import { posHome, visible } from "./screens.ts";

/** A barcode of the shop's goods, by the good's place in `GOODS` (from 0). */
const barcode = (index: number) => ean13(`04010000${String(index + 1).padStart(4, "0")}`);
const indexOf = (name: string) => GOODS.findIndex(([good]) => good === name);

export const retailShots: Shot[] = [
  {
    name: "pos-shop-search",
    shop: "retail",
    screen: "phone",
    guide: "retail.md",
    shows: "Searching the shop's goods by name on a phone",
    height: 330,
    steps: async ({ page }) => {
      await posHome(page);
      await visible(page, "register-search").fill("milo");
      await visible(page, "result-Milo Tin 1kg").waitFor();
    },
  },
  {
    name: "pos-shop-register",
    shop: "retail",
    screen: "tablet",
    guide: "retail.md",
    shows: "The shop's register on the counter tablet, with scanned goods in the cart",
    steps: async ({ page }) => {
      await posHome(page);
      const search = visible(page, "register-search");
      for (const name of [
        "Milo Tin 1kg",
        "Roti Putih",
        "Telur Gred A (10)",
        "Milo Kotak 200ml",
        "Milo Kotak 200ml",
      ]) {
        await search.fill(barcode(indexOf(name)));
        await search.press("Enter");
        await page.waitForTimeout(300);
      }
      await search.fill("");
      await page.getByText("2 × Milo Kotak 200ml").first().waitFor();
    },
  },
  {
    name: "office-item-codes",
    shop: "retail",
    screen: "office",
    guide: "retail.md",
    shows: "An item's SKU and barcodes in the back office",
    steps: async ({ page, t }) => {
      await officeGo(page, "/menu");
      await page.getByRole("button", { name: "Milo Tin 1kg" }).click();
      const dialog = page.getByRole("dialog");
      const codes = dialog.getByRole("textbox", { name: t("office.menu.barcodes") });
      await codes.fill("036000291452");
      await codes.press("Enter");
      await dialog.getByText("0036000291452", { exact: true }).waitFor();
    },
  },
  {
    name: "office-import-preview",
    shop: "retail",
    screen: "office",
    guide: "retail.md",
    shows: "Menu → Import: the preview of a spreadsheet with two rows to fix",
    steps: async ({ page }) => {
      const dir = mkdtempSync(join(tmpdir(), "docs-shots-import-"));
      const file = join(dir, "barang-baru.csv");
      const rows = [
        "name,category,price,tax_code,sku,barcodes",
        `Milo Tin 1kg,Minuman,19.50,NT,MILO-1KG,${barcode(indexOf("Milo Tin 1kg"))}`,
        `Kopi O Kampung 1kg,Minuman,15.90,NT,KOPI-1KG,${ean13("040100000100")}`,
        `Teh Bunga 50,Minuman,7.20,NT,TEH-BUNGA,${ean13("040100000101")}`,
        "Santan Kotak 200ml,Barang runcit,2.60,NT,SANTAN,9.55601E+12",
        `Bihun 400g,Barang runcit,3.10,NT,BIHUN,${ean13("040100000102")}`,
        `Garam Halus 500g,Barang runcit,1.40,NT,GARAM,${barcode(indexOf("Gula Pasir 1kg"))}`,
        `Sos Tiram 510g,Barang runcit,6.80,NT,SOS-TIRAM,${ean13("040100000103")}`,
      ];
      writeFileSync(file, `${rows.join("\r\n")}\r\n`);
      try {
        await officeGo(page, "/menu/import");
        await page.getByTestId("import-file").setInputFiles(file);
        await page.locator("tbody tr").first().waitFor();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  },
];
