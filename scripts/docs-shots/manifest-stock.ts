/**
 * The screenshots of the work of 2026-12-02 in the shop (retail.ts, retail-stock.ts): weighing at
 * the till, the price check, shelf labels, stock on the till and in the back office, variants,
 * scale label rules, the import's mapping step and the customer display. See manifest.ts for what
 * each field means. They run after manifest-retail.ts; the customer display's shot comes last, as
 * it adds a line to the sale the shop's register shot leaves open.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Shot } from "./manifest.ts";
import { officeGo, steadyCode, steadyQr } from "./manifest-steps.ts";
import { RETAIL_OWNER } from "./retail.ts";
import { type Page, posHome, posSettings, visible } from "./screens.ts";
import { HUB_ADDRESS } from "./stage.ts";

/** Keys typed fast with nothing focused, then Enter: a keyboard scanner. */
async function scan(page: Page, code: string): Promise<void> {
  // A string, as this package has no DOM types.
  await page.evaluate("document.activeElement && document.activeElement.blur()");
  await page.keyboard.type(code, { delay: 5 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(700);
}

/** From the register to the till's Stock screen. */
async function openStock(page: Page): Promise<void> {
  await page.getByTestId("staff-menu").click();
  await visible(page, "stock").click();
  await visible(page, "stock-receive").waitFor();
}

/** A file in a fresh temporary folder, removed after `use`. */
async function withFile(name: string, text: string, use: (file: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "docs-shots-"));
  const file = join(dir, name);
  writeFileSync(file, text);
  try {
    await use(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const stockShots: Shot[] = [
  {
    name: "pos-weight-sheet",
    shop: "retail",
    screen: "tablet",
    guide: "retail.md",
    shows: "The weight sheet for prawns weighed in their tub, the tare taken off",
    steps: async ({ page }) => {
      await posHome(page);
      await visible(page, "register-search").fill("udang");
      await visible(page, "result-Udang Putih").click();
      await page.getByTestId("weight-amount").fill("0.361");
      await page.getByTestId("weight-add").waitFor();
      await page.waitForTimeout(300);
    },
  },
  {
    name: "pos-price-check",
    shop: "retail",
    screen: "tablet",
    guide: "retail.md",
    shows: "Check price: a scanned item's card with its price, tax, codes and stock",
    steps: async ({ page }) => {
      await posHome(page);
      await visible(page, "price-check").click();
      await scan(page, "MILO-1KG");
      await visible(page, "price-check-stock").waitFor({ timeout: 10_000 });
    },
  },
  {
    name: "pos-labels",
    shop: "retail",
    screen: "tablet",
    guide: "printing.md",
    shows: "Print labels: the items changed since the last print, ready for the receipt printer",
    steps: async ({ page, t }) => {
      await posHome(page);
      await posSettings(page, t, "printers");
      // The till's receipt printer, once (the tablet keeps it from shot to shot).
      if ((await page.getByText("Kaunter", { exact: true }).count()) === 0) {
        await page.getByText(t("printers.add"), { exact: true }).click();
        await page.getByTestId("printer-name").fill("Kaunter");
        await page.getByTestId("printer-host").fill("192.168.1.50");
        await page.getByTestId("printer-save").click();
        await page.getByText("Kaunter", { exact: true }).first().waitFor();
      }
      await posHome(page);
      await page.getByTestId("staff-menu").click();
      await page.getByTestId("labels").click();
      await page.getByTestId("labels-mode-changed").click();
      await page.getByTestId("labels-changed").waitFor();
    },
  },
  {
    name: "pos-stock",
    shop: "retail",
    screen: "tablet",
    guide: "stock.md",
    shows: "The till's Stock screen: levels with Low and Out, and an item's history beside them",
    steps: async ({ page }) => {
      await posHome(page);
      await openStock(page);
      await visible(page, "stock-row-Milo Tin 1kg").click();
      await visible(page, "stock-history-received").waitFor({ timeout: 15_000 });
    },
  },
  {
    name: "pos-stock-take",
    shop: "retail",
    screen: "phone",
    guide: "stock.md",
    shows: "A stock take on a phone: items counted by scanning, against what was expected",
    steps: async ({ page }) => {
      await posHome(page);
      await openStock(page);
      await visible(page, "stock-take").click();
      await visible(page, "stock-take-search").waitFor();
      for (const code of ["MILO-1KG", "MILO-1KG", "GULA-1KG", "TELUR-10", "TELUR-10"])
        await scan(page, code);
      await visible(page, "stock-take-line-Telur Gred A (10)").waitFor();
    },
    after: async ({ page }) => {
      await visible(page, "stock-take-discard").click();
      await visible(page, "stock-take-discard-confirm").click();
    },
  },
  {
    name: "pos-variants",
    shop: "retail",
    screen: "tablet",
    guide: "stock.md",
    shows: "Tapping an item with sizes on the register: choose one, with each size's stock",
    steps: async ({ page }) => {
      await posHome(page);
      // Search finds each size on its own; the grid has the item, with its sizes behind it.
      await page.getByText("Rumah", { exact: true }).locator("visible=true").first().click();
      await visible(page, "product-Selipar Jepun").click();
      await visible(page, "variant-Saiz 9").waitFor();
      await page.waitForTimeout(600);
    },
    after: async ({ page }) => {
      await visible(page, "variant-close").click();
    },
  },
  {
    name: "office-stock",
    shop: "retail",
    screen: "office",
    guide: "stock.md",
    shows: "The back office's Stock page: tiles with the stock value, levels, low and below zero",
    steps: async ({ page }) => {
      await officeGo(page, "/stock");
      await page.getByTestId("stock-row").first().waitFor();
    },
  },
  {
    name: "office-stock-history",
    shop: "retail",
    screen: "office",
    guide: "stock.md",
    shows: "An item's stock history in the back office: received, adjusted, counted",
    steps: async ({ page }) => {
      await officeGo(page, "/stock");
      await page
        .getByTestId("stock-row")
        .filter({ hasText: "Milo Tin 1kg" })
        .getByRole("button")
        .first()
        .click();
      await page.getByRole("dialog").getByRole("heading").first().waitFor();
      await page.waitForLoadState("networkidle");
    },
  },
  {
    name: "office-stock-take",
    shop: "retail",
    screen: "office",
    guide: "stock.md",
    shows: "A stock take from a spreadsheet: the preview with what differs before saving",
    steps: async ({ page }) => {
      const rows = [
        "sku,name,counted",
        "MILO-1KG,Milo Tin 1kg,15",
        "GULA-1KG,Gula Pasir 1kg,3",
        "TELUR-10,Telur Gred A (10),4",
        "ROTI-PTH,Roti Putih,7",
        "KICAP-M,Kicap Manis 345ml,14",
      ];
      await withFile("kiraan-stok.csv", `${rows.join("\r\n")}\r\n`, async (file) => {
        await officeGo(page, "/stock/take");
        await page.getByTestId("take-file").setInputFiles(file);
        await page.locator("tbody tr").first().waitFor();
        await page.waitForLoadState("networkidle");
      });
    },
  },
  {
    name: "office-product-variants",
    shop: "retail",
    screen: "office",
    guide: "stock.md",
    shows: "An item with variants in the back office: its sizes in till order, Make variants",
    steps: async ({ page }) => {
      await officeGo(page, "/menu");
      await page.getByRole("button", { name: "Selipar Jepun", exact: true }).click();
      await page.getByRole("dialog").getByText("Saiz 10").first().waitFor();
    },
  },
  {
    name: "office-scale-labels",
    shop: "retail",
    screen: "office",
    guide: "retail.md",
    shows: "Shop settings → Scale labels: rules for price and weight labels, and Try a barcode",
    steps: async ({ page, t }) => {
      await officeGo(page, "/settings");
      const heading = page.getByRole("heading", { name: t("office.scale.title"), exact: true });
      await heading.scrollIntoViewIfNeeded();
      await page.evaluate("window.scrollBy(0, -16)");
    },
  },
  {
    name: "office-import-mapping",
    shop: "retail",
    screen: "office",
    guide: "importing.md",
    shows:
      "Importing another system's file: each column with its first rows and what it imports as",
    steps: async ({ page }) => {
      const rows = [
        "Nama Barang,Kumpulan,Harga Jual (RM),Kod Bar,Stok,Kos,Pembekal",
        "Kopi O Kampung 1kg,Minuman,15.90,9556001000016,12,11.20,Borong Maju",
        "Teh Bunga 50,Minuman,7.20,9556001000023,20,5.10,Borong Maju",
        "Bihun 400g,Barang runcit,3.10,9556001000030,30,2.20,Syarikat Lim",
        "Sos Tiram 510g,Barang runcit,6.80,9556001000047,8,4.90,Syarikat Lim",
      ];
      await withFile("senarai-barang.csv", `${rows.join("\r\n")}\r\n`, async (file) => {
        await officeGo(page, "/menu/import");
        await page.getByTestId("import-file").setInputFiles(file);
        await page.locator("tbody tr").first().waitFor();
        await page.waitForLoadState("networkidle");
      });
    },
  },
  {
    name: "office-display-pairing",
    shop: "retail",
    screen: "office",
    guide: "customer-display.md",
    shows: "Devices → Add a customer display: the code, its QR and the address to open",
    steps: async ({ page, screens, t }) => {
      await screens.get("tablet");
      await officeGo(page, "/devices");
      await page.getByRole("button", { name: t("office.display.add") }).click();
      const dialog = page.getByRole("dialog");
      const choose = dialog.getByRole("combobox");
      if (await choose.count()) await choose.selectOption({ label: "Till 1" });
      await dialog.getByTestId("display-pairing-code").waitFor();
      await steadyCode(page, "display-pairing-code", "K7QM-4TZP");
      await steadyQr(
        dialog.locator('svg[role="img"]').first(),
        `${HUB_ADDRESS}/display#code=K7QM-4TZP`,
      );
    },
  },
  {
    name: "office-stock-dark",
    shop: "retail",
    screen: "office",
    fresh: true,
    theme: "dark",
    guide: "back-office.md",
    shows: "The Stock page in the dark theme",
    steps: async ({ page }) => {
      const answer = await page.request.post(`${HUB_ADDRESS}/api/session`, {
        headers: { "x-openkedai-api": "2" },
        data: { email: RETAIL_OWNER.email, password: RETAIL_OWNER.password },
      });
      if (!answer.ok()) throw new Error(`Signing in to the back office: ${answer.status()}`);
      await officeGo(page, "/stock");
      await page.getByTestId("stock-row").first().waitFor();
    },
  },
  {
    name: "display-order",
    shop: "retail",
    screen: "kds",
    fresh: true,
    guide: "customer-display.md",
    shows: "The customer display beside the till: the lines as they're rung up and the total",
    steps: async ({ page, screens, office }) => {
      const till = await screens.get("tablet");
      type Devices = { devices: { id: string; name: string }[] };
      const devices = await office<Devices>("GET", "/api/admin/devices");
      const registerId = devices.devices.find((device) => device.name === "Till 1")?.id;
      if (!registerId) throw new Error("No device called Till 1");
      const { code } = await office<{ code: string }>("POST", "/api/admin/display/pairing", {
        registerId,
      });
      await page.goto(`${HUB_ADDRESS}/display#code=${code}`);
      await page.getByTestId("display-code").waitFor();
      await page.locator('form button[type="submit"]').first().click();
      await page.getByTestId("display-shop").waitFor({ timeout: 20_000 });
      // The till rings up a few goods and a weighed one: the display follows it.
      await posHome(till);
      const search = visible(till, "register-search");
      for (const code of ["MILO-200", "MILO-200", "ROTI-PTH", "TELUR-10"]) {
        await search.fill(code);
        await search.press("Enter");
        await till.waitForTimeout(300);
      }
      await visible(till, "register-search").fill("pisang");
      await visible(till, "result-Pisang Berangan").click();
      await till.getByTestId("weight-amount").fill("0.346");
      await till.getByTestId("weight-add").click();
      await page.getByText("0.346 kg").first().waitFor({ timeout: 20_000 });
      await page.waitForTimeout(500);
    },
  },
];
