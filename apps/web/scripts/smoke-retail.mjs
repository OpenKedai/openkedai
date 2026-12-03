import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importFlow } from "./smoke-import.mjs";
import { stockFlow } from "./smoke-stock.mjs";
import { weighedFlow } from "./smoke-weighed.mjs";

/**
 * Selling goods in the back office smoke test (ADR 0038): the shop becomes a Shop, an item gets
 * a SKU and two barcodes (a UPC-A comes back as 13 digits, a wrong check digit and a barcode
 * another item has are refused in words, Generate makes a shop code), a 2,000-row CSV with 3 bad rows previews with Import
 * off, the fixed file imports, and the export has a row per item; then other systems' files
 * (smoke-import.mjs), items sold by weight (smoke-weighed.mjs) and stock (smoke-stock.mjs).
 */
export async function retailFlow({ page, nav, shot, problems, width, height, device, call }) {
  // Shop settings: the kind of register.
  await nav("Shop settings");
  await page.getByLabel("Kind of register").selectOption("retail");
  await page.getByLabel("Who may enter prices at the till").selectOption("manager");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await page.getByRole("heading", { name: "Register", exact: true }).scrollIntoViewIfNeeded();
  await shot("30-settings-register");
  const { outlet } = await page.evaluate(async () => (await fetch("/api/admin/outlet")).json());
  if (outlet.registerMode !== "retail" || outlet.openPriceRole !== "manager")
    problems.push(`register settings saved as ${outlet.registerMode}, ${outlet.openPriceRole}`);

  // An item with a SKU and two barcodes; new items on a Shop start with NT and no service charge.
  await nav("Menu");
  await page.getByRole("button", { name: "Add item" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Milo Tin 1kg");
  if ((await dialog.getByLabel("Tax code").inputValue()) !== "NT")
    problems.push("a new item on a Shop didn't start with tax code NT");
  if (await dialog.getByLabel("Service charge applies").isChecked())
    problems.push("a new item on a Shop started with service charge");
  await dialog.getByRole("textbox", { name: /^Price/ }).fill("18.90");
  await dialog.getByLabel("SKU").fill("MILO-1KG");
  const barcodeInput = dialog.getByRole("textbox", { name: "Barcodes" });
  await barcodeInput.fill("036000291452");
  await barcodeInput.press("Enter");
  await barcodeInput.fill(ean13("955600100001"));
  await barcodeInput.press("Enter");
  await barcodeInput.fill("4006381333932");
  await barcodeInput.press("Enter");
  await dialog.getByText("the check digit", { exact: false }).waitFor();
  await shot("31-product-barcodes", { fullPage: false });
  await barcodeInput.fill("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });

  // Another item can't take a barcode the first one has: the hub says whose it is.
  await page.getByRole("button", { name: "Add item" }).click();
  await dialog.getByLabel("Name").fill("Coca-Cola 320ml");
  await dialog.getByRole("textbox", { name: /^Price/ }).fill("2.50");
  await dialog.getByRole("textbox", { name: "Barcodes" }).fill("0036000291452");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByText("already belongs to Milo Tin 1kg", { exact: false }).waitFor();
  await shot("32-barcode-taken", { fullPage: false });
  // Generate gives a shop-made EAN-13 from the hub's own range (ADR 0042: 040, segment 000).
  await dialog.getByRole("button", { name: "Generate" }).click();
  await dialog.getByText(/^0400000\d{6}$/).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Search finds it by its UPC-A as typed; the SKU shows under the name; the code comes back as 13.
  await page.getByLabel("Search items").fill("036000291452");
  await page.getByRole("button", { name: "Milo Tin 1kg" }).waitFor();
  // The list filters a moment after typing (a deferred value): wait for it to settle.
  await page
    .waitForFunction(() => document.querySelectorAll("tbody tr").length === 1, null, {
      timeout: 5000,
    })
    .catch(() => problems.push("barcode search found more"));
  if (!(await page.getByText("MILO-1KG").isVisible())) problems.push("SKU not under the name");
  await shot("33-menu-search");
  await page.getByRole("button", { name: "Milo Tin 1kg" }).click();
  for (const code of ["0036000291452", ean13("955600100001")]) {
    if (!(await dialog.getByText(code, { exact: true }).isVisible()))
      problems.push(`barcode ${code} not shown back`);
  }
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByLabel("Search items").fill("");

  // Import: 2,000 rows, 3 of them bad (lines 12, 902 and 2001).
  const dir = mkdtempSync(join(tmpdir(), "openkedai-import-"));
  const bad = join(dir, "products-bad.csv");
  const good = join(dir, "products.csv");
  writeFileSync(bad, productsCsv(true));
  writeFileSync(good, productsCsv(false));
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await page.getByRole("heading", { name: "Import items" }).waitFor();
  await page.getByTestId("import-file").setInputFiles(bad);
  await page.getByText("3 with errors").waitFor();
  const lines = await page.locator("tbody tr td:first-child").allTextContents();
  if (lines.join() !== "12,902,2001") problems.push(`preview's bad rows: ${lines.join()}`);
  for (const words of ["check digit", "is also on line 7", "Excel turned this barcode"]) {
    if ((await page.locator("li:visible", { hasText: words }).count()) === 0)
      problems.push(`preview doesn't say "${words}"`);
  }
  const importButton = page.getByRole("button", { name: /^Import .*items?$/ });
  if (await importButton.isEnabled()) problems.push("Import was enabled with errors");
  if (width >= 1024) {
    for (const [w, h] of [
      [1280, 900],
      [768, 1024],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await shot(`34-import-errors-${w}`);
    }
    await page.setViewportSize({ width, height });
  } else {
    await shot("34-import-errors");
  }

  // The fixed file: 2,000 new items.
  await page.getByTestId("import-file").setInputFiles(good);
  await page.getByText("2,000 new").waitFor();
  await shot("35-import-ready");
  await page.getByRole("button", { name: "Import 2,000 items" }).click();
  await page.getByText("Imported: 2,000 new", { exact: false }).waitFor();
  await shot("36-import-done");
  rmSync(dir, { recursive: true, force: true });

  // The export has a row for every item on the menu.
  const counts = await page.evaluate(async () => {
    const menu = await (await fetch("/api/admin/menu")).json();
    const csv = await (await fetch("/api/admin/products/export.csv")).text();
    const rows = csv.split("\r\n").filter((line) => line.trim()).length - 1;
    return { products: menu.products.length, rows };
  });
  if (counts.products < 2001 || counts.rows !== counts.products)
    problems.push(`export has ${counts.rows} rows for ${counts.products} items`);

  // In Malay on a phone: the search and an item with its codes.
  if (width < 1024) {
    await nav("Account");
    await page.getByLabel("Language").selectOption("ms");
    await page.getByRole("heading", { name: "Akaun" }).waitFor();
    await nav("Menu", "Menu");
    await page.getByLabel("Cari item").fill("milo tin");
    await page.getByRole("button", { name: "Milo Tin 1kg" }).click();
    await page.getByRole("dialog").getByText("Kod bar", { exact: true }).waitFor();
    await shot("37-ms-product", { fullPage: false });
    await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();
    await nav("Akaun", "Menu");
    await page.getByLabel("Bahasa").selectOption("en");
    await page.getByRole("heading", { name: "Account" }).waitFor();
  }

  await importFlow({ page, nav, shot, problems, width, height });
  await weighedFlow({ page, nav, shot, problems, width, height, device, call });
  await stockFlow({ page, nav, shot, problems, width, height, device, call });
}

/** An EAN-13: twelve digits and their GS1 check digit. */
function ean13(twelve) {
  const sum = [...twelve].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return `${twelve}${(10 - (sum % 10)) % 10}`;
}

/** 2,000 goods in English, Malay and Chinese, each with a SKU and a barcode. */
function productsCsv(withMistakes) {
  const names = ["Milo Kotak", "Biskut Kelapa", "白咖啡"];
  const rows = ["name,category,price,tax_code,sku,barcodes"];
  for (let i = 0; i < 2000; i++) {
    let barcode = ean13(`04${String(i).padStart(10, "0")}`);
    if (withMistakes && i === 10)
      barcode = `${barcode.slice(0, 12)}${(Number(barcode[12]) + 1) % 10}`;
    if (withMistakes && i === 900) barcode = ean13(`04${String(5).padStart(10, "0")}`);
    if (withMistakes && i === 1999) barcode = "4.00638E+12";
    const price = `${1 + (i % 50)}.${String(i % 100).padStart(2, "0")}`;
    rows.push(`${names[i % 3]} ${i},Rak ${i % 40},${price},,SKU-${i},${barcode}`);
  }
  return `${rows.join("\r\n")}\r\n`;
}
