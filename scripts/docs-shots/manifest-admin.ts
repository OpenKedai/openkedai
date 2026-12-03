/**
 * The café's screenshots for running the shop: e-invoicing, the back office, staff hours and
 * printing. See manifest.ts for what each field means.
 */
import type { Shot } from "./manifest.ts";
import { officeGo } from "./manifest-steps.ts";
import { posHome, posSettings, type Steps, visible } from "./screens.ts";
import { HUB_ADDRESS } from "./stage.ts";

export const adminShots: Shot[] = [
  // ---- E-invoicing ----
  {
    name: "office-einvoicing",
    shop: "cafe",
    screen: "office",
    guide: "e-invoicing.md",
    shows: "The back office's E-invoicing page with the business details filled in",
    steps: async ({ page, t }) => {
      await officeGo(page, "/einvoice");
      await page.getByText(t("office.einvoice.ready")).waitFor();
    },
  },

  // ---- The back office ----
  {
    name: "office-reports",
    shop: "cafe",
    screen: "office",
    guide: "back-office.md",
    shows: "The back office's Reports for the day",
    steps: async ({ page }) => {
      await officeGo(page, "/");
      await page.getByText("Nasi Lemak").first().waitFor();
    },
  },
  {
    name: "office-shop-settings",
    shop: "cafe",
    screen: "office",
    guide: "back-office.md",
    shows: "The back office's Shop settings",
    steps: async ({ page, t }) => {
      await officeGo(page, "/settings");
      await page.getByRole("textbox", { name: t("office.setup.shopName") }).waitFor();
    },
  },

  // ---- Staff hours ----
  {
    name: "pos-hours",
    shop: "cafe",
    screen: "tablet",
    guide: "staff-hours.md",
    shows: "The Hours screen on the counter: who is clocked in today",
    steps: async ({ page }) => {
      await posHome(page);
      await page.getByTestId("staff-menu").click();
      await page.getByTestId("clock").click();
      await visible(page, "attendance-day").waitFor();
    },
  },
  {
    name: "office-staff-hours",
    shop: "cafe",
    screen: "office",
    guide: "staff-hours.md",
    shows: "The back office's Staff hours for the day",
    steps: async ({ page }) => {
      await officeGo(page, "/hours");
      await page.getByRole("heading", { name: "Ali" }).waitFor();
    },
  },

  // ---- Printing ----
  {
    name: "pos-printer-form",
    shop: "cafe",
    screen: "tablet",
    fresh: true,
    guide: "printing.md",
    shows: "Settings → Printers → Add printer, filled in for the counter's receipt printer",
    steps: async ({ page, t }) => {
      await freshShop(page);
      await posSettings(page, t, "printers");
      await page.getByText(t("printers.add"), { exact: true }).click();
      await page.getByTestId("printer-name").fill("Counter");
      await page.getByTestId("printer-host").fill("192.168.1.50");
      await page.getByTestId("printer-name").click();
    },
  },
];

/** A shop of its own on a new device (single-device mode), signed in as its owner. */
async function freshShop(page: Steps["page"]) {
  await page.goto(`${HUB_ADDRESS}/`);
  await page.getByTestId("setup-outlet-name").fill("Kedai Kopi Aminah", { timeout: 60_000 });
  await page.getByTestId("setup-owner-name").fill("Aminah");
  await page.getByTestId("setup-pin").fill("1234");
  await page.getByTestId("setup-sst").fill("W10-1808-32000123");
  await page.getByTestId("setup-start").click();
  await page.getByTestId("pin-1").waitFor({ timeout: 60_000 });
  for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
  await page.getByTestId("staff-menu").waitFor({ timeout: 30_000 });
}
