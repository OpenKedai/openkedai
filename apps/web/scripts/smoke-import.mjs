import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeXlsx } from "../../server/src/backoffice/import/xlsx.testkit.ts";

/**
 * Importing other systems' files in the back office smoke test (ADR 0038): a Loyverse export is
 * recognised and imported with its variants, a file with Malay headers gets one column mapped by
 * hand, and a Square-style Excel workbook is read. Every row is made up.
 */
export async function importFlow({ page, nav, shot, problems, width, height }) {
  const dir = mkdtempSync(join(tmpdir(), "openkedai-import-files-"));
  const open = async (file) => {
    await nav("Menu");
    await page.getByRole("link", { name: "Import", exact: true }).click();
    await page.getByRole("heading", { name: "Import items" }).waitFor();
    await page.getByTestId("import-file").setInputFiles(file);
  };
  const sizes = width >= 1024 ? [1280, 768] : [375];

  // A Loyverse export: recognised, variants named, columns it can't use listed.
  const loyverse = join(dir, "export_items.csv");
  writeFileSync(
    loyverse,
    [
      'Handle,SKU,Name,Category,Description,Sold by weight,Option 1 name,Option 1 value,Option 2 name,Option 2 value,Option 3 name,Option 3 value,Cost,Barcode,SKU of included item,Quantity of included item,Track stock,Available for sale [Kedai Contoh],Price [Kedai Contoh],In stock [Kedai Contoh],Low stock [Kedai Contoh],"Modifier - ""Extra shot""","Tax - ""SST"" (6%)"',
      "teh-tarik,L-10001,Teh Tarik,Minuman,,N,Size,Regular,,,,,0.50,,,,N,Y,2.50,,,Y,Y",
      "teh-tarik,L-10002,,,,,Size,Large,,,,,0.60,,,,N,Y,3.50,,,Y,Y",
      "nasi-lemak,L-10003,Nasi Lemak,Makanan,,N,,,,,,,,,,,Y,Y,,12,,N,N",
    ].join("\r\n"),
  );
  await open(loyverse);
  await page.getByText("Recognised from its columns as Loyverse.").waitFor();
  await page.getByText("3 new").waitFor();
  const notes = await page.getByTestId("import-notes").textContent();
  for (const words of [
    'Modifier - "Extra shot"',
    "variant becomes an item of its own",
    "choose Variant of",
    "Stock and cost come from",
    "In stock [Kedai Contoh]",
  ])
    if (!notes?.includes(words)) problems.push(`Loyverse preview doesn't say "${words}"`);
  if (!(await page.getByText("Teh Tarik (Large)").isVisible()))
    problems.push("a Loyverse variant isn't named Item (Option)");
  // Its stock and cost columns (ADR 0040): Nasi Lemak starts with 12 on hand, the teas' costs.
  for (const words of ["Stock 0 → 12", "Cost RM0.50", "1 stock count", "2 costs"]) {
    if ((await page.getByText(words, { exact: false }).count()) === 0)
      problems.push(`Loyverse preview doesn't say "${words}"`);
  }
  for (const w of sizes) {
    await page.setViewportSize({ width: w, height: w > 1000 ? 900 : 1024 });
    await shot(`38-import-recognised-${w}`);
  }
  await page.setViewportSize({ width, height });
  await page.getByTestId("import-notes").scrollIntoViewIfNeeded();
  await shot("39-import-notes", { fullPage: false });
  await page.getByRole("button", { name: "Import 3 items" }).click();
  await page.getByText("Imported: 3 new", { exact: false }).waitFor();
  await page.getByText("Stock counted for 1 item.", { exact: false }).waitFor();

  // Any other file: Malay headers; "Jumlah" (the price) isn't guessed, so the owner maps it.
  const other = join(dir, "senarai-barang.csv");
  writeFileSync(
    other,
    "﻿Nama Produk,Kod Produk,Jumlah,Catatan\r\nKopi Kampung 1kg,KK-1,RM 18.50,serbuk\r\nGula Melaka,GM-1,RM 6.90,\r\n",
  );
  await open(other);
  await page.getByText("2 with errors").waitFor();
  const amount = page.getByTestId("import-mapping").locator("li", { hasText: "Jumlah" });
  await amount.getByRole("combobox").selectOption("price");
  await page.getByText("2 new").waitFor();
  for (const w of sizes) {
    await page.setViewportSize({ width: w, height: w > 1000 ? 900 : 1024 });
    await shot(`40-import-mapping-${w}`);
  }
  await page.setViewportSize({ width, height });
  await page.getByRole("button", { name: "Import 2 items" }).click();
  await page.getByText("Imported: 2 new", { exact: false }).waitFor();

  // An Excel workbook like Square's export: read from its first sheet, archived row left out.
  const square = join(dir, "square-items.xlsx");
  writeFileSync(
    square,
    makeXlsx([
      ["Token", "Item Name", "Variation Name", "SKU", "Categories", "GTIN", "Price", "Archived"],
      ["", "Roti Canai", "Regular", "SQ-RC", "Sarapan", "", 1.8, "N"],
      ["", "Iced Latte", "Small", "SQ-ILS", "Minuman > Sejuk", 4006381333931, 9, "N"],
      ["", "Iced Latte", "Large", "SQ-ILL", "Minuman > Sejuk", "", 11, "N"],
      ["", "Old item", "Regular", "SQ-OLD", "", "", 5, "Y"],
    ]),
  );
  await open(square);
  await page.getByText("Recognised from its columns as Square.").waitFor();
  await page.getByText("Excel file: the first sheet is read.").waitFor();
  await page.getByText("3 new").waitFor();
  if (!(await page.getByText("Iced Latte (Small)").isVisible()))
    problems.push("the Square workbook's variation isn't named Item (Option)");
  await shot("41-import-excel");
  await page.getByRole("button", { name: "Import 3 items" }).click();
  await page.getByText("Imported: 3 new", { exact: false }).waitFor();
  rmSync(dir, { recursive: true, force: true });

  const names = await page.evaluate(async () =>
    (await (await fetch("/api/admin/menu")).json()).products.map((product) => product.name),
  );
  for (const name of ["Teh Tarik (Large)", "Kopi Kampung 1kg", "Iced Latte (Large)"])
    if (!names.includes(name)) problems.push(`"${name}" wasn't imported`);
  if (names.includes("Old item")) problems.push("an archived Square item was imported");

  // The mapping step in Chinese and Malay on the phone.
  if (width < 1024) {
    for (const [lang, account, language] of [
      ["zh-Hans", "账户", "语言"],
      ["ms", "Akaun", "Bahasa"],
    ]) {
      await nav("Account");
      await page.getByLabel("Language").selectOption(lang);
      await page.getByRole("heading", { name: account }).waitFor();
      await page.goto(`${new URL(page.url()).origin}/menu/import`);
      await page.getByTestId("import-file").setInputFiles(otherFile());
      await page.getByTestId("import-mapping").waitFor();
      await shot(`42-import-${lang}`);
      await page.goto(`${new URL(page.url()).origin}/account`);
      await page.getByLabel(language).selectOption("en");
      await page.getByRole("heading", { name: "Account" }).waitFor();
    }
  }
}

/** A file from elsewhere with Malay headers, for the language screenshots of the mapping step. */
function otherFile() {
  const dir = mkdtempSync(join(tmpdir(), "openkedai-import-lang-"));
  const path = join(dir, "senarai.csv");
  writeFileSync(
    path,
    "Nama Produk,Kategori,Harga (RM),Kod Bar,Catatan\r\nAir Mineral 500ml,Minuman,1.20,,sejuk\r\nRoti Bakar,Sarapan,RM 2.50,,\r\n",
  );
  return path;
}
