/**
 * The café's screenshots for service: running a hub, tables, the kitchen display, payments and QR
 * ordering. See manifest.ts for what each field means.
 */
import { at } from "./clock.ts";
import type { Shot } from "./manifest.ts";
import { guestTableUrl, officeGo, sendGuestOrder, steadyQrCodes } from "./manifest-steps.ts";
import { posHome, posSettings, visible } from "./screens.ts";
import { HUB_ADDRESS } from "./stage.ts";

export const serviceShots: Shot[] = [
  // ---- Running a hub ----
  {
    name: "office-setup-wizard",
    shop: "cafe",
    screen: "office",
    fresh: true,
    guide: "back-office.md",
    shows: "The back office's Set up a new shop wizard, at the shop's details",
    steps: async ({ page, t }) => {
      await page.goto(`${HUB_ADDRESS}/`);
      await page.getByRole("link", { name: t("office.signIn.newShop") }).click();
      await page.getByLabel(t("office.setup.code")).fill("K7QM-2XPA");
      await page.getByRole("button", { name: t("office.next") }).click();
      await page.getByLabel(t("office.setup.shopName")).fill("Restoran Seri Melati");
      await page.getByLabel(t("office.setup.sstNumber")).fill("W10-1808-32000456");
    },
  },
  {
    name: "pos-hub-connected",
    shop: "cafe",
    screen: "tablet",
    guide: "hub.md",
    shows: "Settings → Hub on the counter tablet, connected and up to date",
    steps: async ({ page, t }) => {
      await posHome(page);
      await posSettings(page, t, "hub");
      await page.getByText(t("hub.status.idle"), { exact: true }).waitFor({ timeout: 20_000 });
    },
  },
  {
    name: "pos-join-hub",
    shop: "cafe",
    screen: "phone",
    fresh: true,
    guide: "hub.md",
    shows: "A new phone joining the hub with a pairing code",
    height: 520,
    steps: async ({ page }) => {
      await page.goto(`${HUB_ADDRESS}/`);
      await page.getByTestId("setup-join").click({ timeout: 60_000 });
      await page.getByTestId("join-address").fill("192.168.1.20");
      await page.getByTestId("join-code").fill("JY29-G2ZN");
      await page.getByTestId("join-device-name").fill("Waiter phone 2");
      await page.getByTestId("join-device-name").blur();
    },
  },
  {
    name: "office-devices",
    shop: "cafe",
    screen: "office",
    guide: "hub.md",
    shows: "The back office's Devices page: the shop's tablets, phone and kitchen screen",
    steps: async ({ page, screens }) => {
      // Every device paired first, so the list is the same whichever shots ran before.
      for (const screen of ["tablet", "phone", "kds"] as const) await screens.get(screen);
      await officeGo(page, "/devices");
      await page.getByRole("cell", { name: "Waiter phone" }).waitFor();
    },
  },

  // ---- Tables, split bills and refunds ----
  {
    name: "pos-floor-plan",
    shop: "cafe",
    screen: "tablet",
    guide: "tables-and-split-bills.md",
    shows: "The floor plan: free, ordering, bill printed and paid tables",
    steps: async ({ page }) => {
      await posHome(page);
      await visible(page, "tables").click();
      await page.getByTestId("table-P1").waitFor();
    },
  },
  {
    name: "pos-line-seat",
    shop: "cafe",
    screen: "phone",
    guide: "tables-and-split-bills.md",
    shows: "On the waiter's phone, an item's seat and who sold it",
    height: 344,
    steps: async ({ page }) => {
      await posHome(page);
      await visible(page, "tables").click();
      await page.getByTestId("table-6").click();
      await visible(page, "view-cart").click();
      await page.getByText("1 × Laksa Penang").last().click();
      await page.getByTestId("sold-by").waitFor();
      await page.waitForTimeout(500);
    },
  },
  {
    name: "pos-split-by-seat",
    shop: "cafe",
    screen: "tablet",
    guide: "tables-and-split-bills.md",
    shows: "Splitting table 6's bill by seat, before saving",
    steps: async ({ page }) => {
      await posHome(page);
      await visible(page, "tables").click();
      await page.getByTestId("table-6").click();
      await visible(page, "order-actions").click();
      await page.getByTestId("action-split").click();
      await page.getByTestId("split-by-seats").click();
      await page.getByTestId("split-preview").waitFor();
    },
  },

  // ---- Kitchen display ----
  {
    name: "kds-tickets",
    shop: "cafe",
    screen: "kds",
    guide: "kitchen-display.md",
    shows: "The Kitchen station's screen, with tickets of different ages",
    steps: async ({ page }) => {
      await page.getByTestId("kds-tab-cook").click();
      await page.getByTestId("kds-ticket").first().waitFor();
    },
  },
  {
    name: "kds-pair",
    shop: "cafe",
    screen: "kds",
    fresh: true,
    guide: "kitchen-display.md",
    shows: "A new kitchen screen at /kds, asking for a pairing code",
    steps: async ({ page }) => {
      await page.goto(`${HUB_ADDRESS}/kds`);
      await page.getByTestId("kds-code").fill("JY29-G2ZN");
      await page.getByTestId("kds-code").blur();
    },
  },
  {
    name: "office-kitchen",
    shop: "cafe",
    screen: "office",
    guide: "kitchen-display.md",
    shows: "The back office's Kitchen page: two stations and how to set up a screen",
    steps: async ({ page }) => {
      await officeGo(page, "/kitchen");
      await page.getByRole("button", { name: "Drinks" }).waitFor();
    },
  },

  // ---- Payments ----
  {
    name: "office-payment-types",
    shop: "cafe",
    screen: "office",
    guide: "payments.md",
    shows: "The back office's Payments page with two payment types",
    steps: async ({ page }) => {
      await officeGo(page, "/payments");
      await page.getByRole("button", { name: "Maybank card" }).waitFor();
    },
  },
  {
    name: "pos-pay-other",
    shop: "cafe",
    screen: "tablet",
    guide: "payments.md",
    shows:
      "Checkout on the counter: paid on the bank's terminal, asking for the card's last 4 digits",
    steps: async ({ page, t }) => {
      await posHome(page);
      await visible(page, "tables").click();
      await page.getByTestId("table-2").click();
      await visible(page, "charge").click();
      await page.getByText(t("checkout.other"), { exact: true }).click();
      await page.getByText("Maybank card", { exact: true }).click();
      await page.getByTestId("tender-last4").fill("4242");
      await page.getByTestId("tender-last4").blur();
    },
  },

  // ---- QR table ordering ----
  {
    name: "office-qr-ordering",
    shop: "cafe",
    screen: "office",
    guide: "qr-ordering.md",
    shows: "The back office's QR ordering page with the tables' codes",
    steps: async ({ page, t }) => {
      await officeGo(page, "/qr");
      await page.getByTestId("guest-table").first().waitFor();
      await steadyQrCodes(page);
      await page
        .getByRole("heading", { name: t("office.guest.codes"), exact: true })
        .evaluate((heading: { scrollIntoView(options: object): void }) =>
          heading.scrollIntoView({ block: "start" }),
        );
    },
  },
  {
    name: "guest-menu",
    shop: "cafe",
    screen: "guest",
    guide: "qr-ordering.md",
    shows: "The guest page on a phone at table 4: the menu",
    steps: async ({ page, office }) => {
      await page.goto(await guestTableUrl(office, "4"));
      await page.getByText("Nasi Lemak").first().waitFor();
    },
  },
  {
    name: "guest-item",
    shop: "cafe",
    screen: "guest",
    guide: "qr-ordering.md",
    shows: "The guest page: choosing a drink's options and adding a note",
    steps: async ({ page, office, t }) => {
      await page.goto(await guestTableUrl(office, "4"));
      await page.getByTestId("guest-item").filter({ hasText: "Teh Tarik" }).click();
      const sheet = page.getByRole("dialog", { name: "Teh Tarik" });
      await sheet.getByLabel("Ais").check();
      await sheet.getByLabel("Kurang manis").check();
      await sheet.getByLabel(t("guest.note")).fill("Ais sikit");
    },
  },
  {
    name: "pos-qr-orders",
    shop: "cafe",
    screen: "tablet",
    guide: "qr-ordering.md",
    shows: "A guest's order from table 4 waiting on the counter, to accept or reject",
    lead: 4,
    steps: async ({ page, hubUrl, office }) => {
      await sendGuestOrder(hubUrl, office, "4");
      await posHome(page);
      // The list says how long each order has waited as it opens: open it at the time shown.
      await page.clock.setSystemTime(at("11:44:50"));
      await visible(page, "qr-orders-button").click({ timeout: 20_000 });
      await page.getByTestId("qr-request").waitFor({ timeout: 20_000 });
    },
    after: async ({ page }) => {
      await page.getByTestId("qr-reject").click();
      await page.getByTestId("qr-reject-confirm").click();
      await page.getByTestId("qr-request").waitFor({ state: "detached" });
    },
  },
];
