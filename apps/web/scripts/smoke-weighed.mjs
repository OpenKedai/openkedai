import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monotonicFactory } from "ulid";

/**
 * Items sold by weight or length in the back office smoke test (ADR 0039): an item sold per kg
 * with a tare and a scale code (a second item can't take the code), the menu list's price per
 * unit, two scale label rules in Shop settings with "Try a barcode" reading a weight and a price
 * label, a weighed sale in the report, and an import with the new columns (a bad unit refused in
 * words) whose export carries them back. On a phone, the form and the rules in Chinese.
 */
export async function weighedFlow({ page, nav, shot, problems, width, height, device, call }) {
  const dialog = page.getByRole("dialog");

  // An item sold per kilogram, with a tare and a scale code.
  await nav("Menu");
  await page.getByRole("button", { name: "Add item" }).click();
  await dialog.getByLabel("Name").fill("Prawns");
  await dialog.getByLabel("Sold by").selectOption("kg");
  await dialog.getByRole("textbox", { name: /^Price per kg/ }).fill("12.90");
  if (!(await dialog.getByLabel("Price at sale").isDisabled()))
    problems.push("price at sale stays on for an item sold by weight");
  await dialog.getByLabel("Tare (kg)").fill("0.015");
  await dialog.getByLabel("Scale code").fill("1234");
  await shot("43-product-weighed", { fullPage: false });
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });

  // Another item can't take the scale code: the hub says whose it is, under the field.
  await page.getByRole("button", { name: "Add item" }).click();
  await dialog.getByLabel("Name").fill("Udang galah");
  await dialog.getByLabel("Sold by").selectOption("kg");
  await dialog.getByRole("textbox", { name: /^Price per kg/ }).fill("45.00");
  await dialog.getByLabel("Scale code").fill("1234");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByText("Scale code 1234 already belongs to Prawns").waitFor();
  await shot("44-scale-code-taken", { fullPage: false });
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // The list: price per kg and the scale code, found by the code.
  await page.getByLabel("Search items").fill("1234");
  await page.getByRole("button", { name: "Prawns" }).waitFor();
  for (const words of ["RM12.90/kg", "Scale 1234"]) {
    if (!(await page.getByText(words, { exact: true }).first().isVisible()))
      problems.push(`menu list doesn't show "${words}"`);
  }
  await shot("45-menu-weighed");
  const menu = await page.evaluate(async () => (await fetch("/api/admin/menu")).json());
  const prawns = menu.products.find((product) => product.name === "Prawns");
  if (prawns?.unit !== "kg" || prawns.tare !== 15 || prawns.scaleCode !== 1234)
    problems.push(`Prawns saved as ${JSON.stringify(prawns && [prawns.unit, prawns.tare])}`);
  await page.getByLabel("Search items").fill("");

  // Scale labels: off with no rules; 22 weight in grams and 21 price in sen.
  await nav("Shop settings");
  const card = page.locator("section", {
    has: page.getByRole("heading", { name: "Scale labels" }),
  });
  await card.getByText("No rules: scale labels are off", { exact: false }).waitFor();
  await card.getByRole("button", { name: "Add a rule" }).click();
  await card.getByLabel("Starts with").first().selectOption("22");
  await card.getByRole("button", { name: "Add a rule" }).click();
  const second = card.getByTestId("scale-rules").locator("li").nth(1);
  await second.getByLabel("Starts with").selectOption("21");
  await second.getByLabel("Carries").selectOption("price");
  if ((await second.getByLabel("Decimals").inputValue()) !== "2")
    problems.push("a price rule didn't start with 2 decimals");
  const tryField = card.getByLabel("Try a barcode");
  const reading = card.getByTestId("scale-reading");
  const expectReading = async (code, words) => {
    await tryField.fill(code);
    const text = await reading.textContent();
    if (!text?.includes(words)) problems.push(`${code} read as "${text}", not "${words}"`);
  };
  await expectReading("2101234004456", "Prawns, RM4.45 (about 0.345 kg)");
  await expectReading("2012345123458", "No rule for barcodes starting 20");
  await expectReading("2201234003464", "check digit");
  await expectReading("2201234003463", "Prawns, 0.346 kg × RM12.90/kg = RM4.46");
  await card.scrollIntoViewIfNeeded();
  await shot("46-scale-rules", { fullPage: false });
  if (width >= 1024) {
    for (const [w, h] of [
      [1280, 900],
      [768, 1024],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await card.scrollIntoViewIfNeeded();
      await shot(`46-scale-rules-${w}`, { fullPage: false });
    }
    await page.setViewportSize({ width, height });
  }
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  await reading.scrollIntoViewIfNeeded();
  await shot("47-scale-try", { fullPage: false });
  const { outlet } = await page.evaluate(async () => (await fetch("/api/admin/outlet")).json());
  const saved = (outlet.scaleBarcodes ?? []).map((rule) => `${rule.prefix}${rule.embedded}`);
  if (saved.join() !== "22weight,21price") problems.push(`scale rules saved as ${saved.join()}`);

  // A weighed sale (vector W2) shows its weight in the report.
  if (device) {
    const pushed = await call(
      "POST",
      "/api/events",
      { events: weighedSale(device, prawns) },
      device.deviceToken,
    );
    if (pushed.inserted !== 5)
      problems.push(`weighed sale not stored: ${JSON.stringify(pushed.rejected)}`);
    await nav("Reports");
    await page.getByText("0.850 kg", { exact: true }).waitFor();
    await page.getByText("0.850 kg", { exact: true }).scrollIntoViewIfNeeded();
    await shot("48-report-weighed", { fullPage: false });
  }

  // An import with the new columns: a bad unit is refused, the fixed file imports, the export
  // carries them back.
  const dir = mkdtempSync(join(tmpdir(), "openkedai-import-weighed-"));
  const file = (name, rows) => {
    const path = join(dir, name);
    writeFileSync(
      path,
      `${["name,price,tax_code,unit,tare,scale_code", ...rows].join("\r\n")}\r\n`,
    );
    return path;
  };
  const rows = ["Ikan kembung,15.90,,kg,0.020,2001", "Minyak masak,8.50,,l,,", "Tali,1.20,,m,,"];
  await nav("Menu");
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await page.getByRole("heading", { name: "Import items" }).waitFor();
  await page
    .getByTestId("import-file")
    .setInputFiles(file("weighed-bad.csv", [...rows, "Beras,3.20,,g,,"]));
  await page.getByText("1 with errors").waitFor();
  if ((await page.locator("li:visible", { hasText: "isn't a unit" }).count()) === 0)
    problems.push("the import doesn't say a bad unit isn't a unit");
  await shot("49-import-weighed-error");
  await page.getByTestId("import-file").setInputFiles(file("weighed.csv", rows));
  await page.getByText("3 new").waitFor();
  for (const words of ["RM15.90/kg", "Scale 2001 · tare 0.020 kg"]) {
    if ((await page.getByText(words, { exact: true }).count()) === 0)
      problems.push(`import preview doesn't show "${words}"`);
  }
  await shot("50-import-weighed");
  await page.getByRole("button", { name: "Import 3 items" }).click();
  await page.getByText("Imported: 3 new", { exact: false }).waitFor();
  rmSync(dir, { recursive: true, force: true });
  const csv = await page.evaluate(async () =>
    (await fetch("/api/admin/products/export.csv")).text(),
  );
  for (const cells of ["Prawns,", ",kg,0.015,1234", "Ikan kembung,", ",kg,0.020,2001", ",l,,"]) {
    if (!csv.includes(cells)) problems.push(`product export lacks "${cells}"`);
  }

  // On a phone, in Chinese: the item's form and the scale label rules.
  if (width < 1024) {
    await nav("Account");
    await page.getByLabel("Language").selectOption("zh-Hans");
    await page.getByRole("heading", { name: "账户" }).waitFor();
    await nav("菜单", "导航");
    await page.getByRole("button", { name: "Prawns" }).click();
    await dialog.getByLabel("销售方式").waitFor();
    await dialog.getByLabel("秤码").scrollIntoViewIfNeeded();
    await shot("51-zh-product-weighed", { fullPage: false });
    await dialog.getByRole("button", { name: "取消" }).click();
    await nav("店铺设置", "导航");
    const zhCard = page.locator("section", { has: page.getByRole("heading", { name: "秤标签" }) });
    await zhCard.getByLabel("试读条码").fill("2201234003463");
    await zhCard.getByTestId("scale-reading").scrollIntoViewIfNeeded();
    await shot("52-zh-scale-rules", { fullPage: false });
    await nav("账户", "导航");
    await page.getByLabel("语言").selectOption("en");
    await page.getByRole("heading", { name: "Account" }).waitFor();
  }
}

/** Vector W2 as a device writes it: Ikan siakap 0.850 kg at RM68.00/kg and two teh tarik. */
function weighedSale(device, fish) {
  const ulid = monotonicFactory();
  let seq = 0;
  const orderId = `smoke-weighed-${Date.now()}`;
  const event = (type, payload, schemaVersion = 1) => ({
    id: ulid(),
    type,
    schemaVersion,
    tenantId: device.tenantId,
    outletId: device.outletId,
    deviceId: device.deviceId,
    staffId: "smoke-staff",
    orderId,
    deviceSeq: 1000 + ++seq,
    occurredAt: localTime(),
    payload,
  });
  const tax = { code: "SR6", kind: "standard", rateBasisPoints: 600 };
  const line = { modifiers: [], tax, serviceCharge: true };
  return [
    event("order.opened", {
      channel: "dine_in",
      pricing: "exclusive",
      serviceChargeBasisPoints: 1000,
      serviceChargeBase: "before_tax",
    }),
    event(
      "order.item_added",
      {
        ...line,
        lineId: "w1",
        productId: fish?.id ?? "fish",
        name: "Ikan siakap",
        unitPrice: 6800,
        quantity: 850,
        unit: "kg",
      },
      2,
    ),
    event(
      "order.item_added",
      { ...line, lineId: "w2", productId: "teh", name: "Teh Tarik", unitPrice: 320, quantity: 2 },
      2,
    ),
    event("order.payment_recorded", {
      paymentId: "wp1",
      method: "cash",
      amount: 7445,
      rounding: -2,
      tendered: 8000,
      change: 555,
    }),
    event("order.closed", { receiptNumber: "K1-T2-0901" }),
  ];
}

/** Now as a device stamps it: local time with its offset. */
function localTime() {
  const offset = -new Date().getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const local = new Date(Date.now() + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${sign}${pad(offset / 60)}:${pad(offset % 60)}`;
}
