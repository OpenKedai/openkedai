/**
 * The POS app's theme (light, dark or the device's), from Settings → Language:
 * the theme opposite the device's applies at once without a reload, is remembered on the device
 * (still there after a reload, before the PIN pad is used), and "Same as the device" goes back.
 * Ends on Settings → Shop, signed in, with the theme following the device again.
 */

/** The page colour the app paints on the web build's body for each theme (ui/use-theme.tsx). */
const PAGE = { light: "rgb(255, 248, 235)", dark: "rgb(28, 19, 13)" };

const pageColour = (page) => page.evaluate(() => document.body.style.backgroundColor);

async function expectPage(page, scheme, problems, when) {
  // The store and the effect run on the next frame after a tap.
  for (let tries = 0; tries < 20; tries++) {
    if ((await pageColour(page)) === PAGE[scheme]) return;
    await page.waitForTimeout(100);
  }
  problems.push(`the page is ${await pageColour(page)}, not ${scheme}, ${when}`);
}

export async function themeFlow(page, { shot, problems, device }) {
  const other = device === "dark" ? "light" : "dark";
  await expectPage(page, device, problems, "following the device");
  await page.getByText("Language", { exact: true }).click();
  await page.getByTestId(`theme-${other}`).waitFor();
  await shot("8c-settings-language");
  await page.getByTestId(`theme-${other}`).click();
  await expectPage(page, other, problems, `once ${other} is chosen`);
  await shot(`8d-settings-theme-${other}`);
  // Remembered on the device: after a reload the PIN pad is already in the chosen theme.
  await page.reload();
  await page.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
  await expectPage(page, other, problems, "after a reload");
  await shot(`8e-login-${other}`);
  for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
  await page.getByTestId("staff-menu").click();
  await page.getByTestId("settings").click();
  await page.getByText("Language", { exact: true }).click();
  await page.getByTestId("theme-system").click();
  await expectPage(page, device, problems, `back on "Same as the device"`);
  await page.getByText("Shop", { exact: true }).first().click();
  await page.getByText("Outlet code (on receipts)").waitFor();
}
