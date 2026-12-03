/**
 * Stages a shop on the hub and says how each screen joins it the first time it's used: POS pages
 * pair with a code from the back office (and the counter opens its shift), the back office signs
 * in as the owner, the kitchen display pairs and picks its station.
 */
import type { Locale } from "@openkedai/i18n";
import { OWNER, type SetTime, stageCafe } from "./cafe.ts";
import { type Office, pairingCode } from "./office.ts";
import { RETAIL_OWNER, stageRetail } from "./retail.ts";
import { joinHub, type Page, type ScreenSetup, translator, typePin } from "./screens.ts";
import { HUB_ADDRESS, type Stage } from "./stage.ts";

export async function prepare(
  shop: "cafe" | "retail",
  { stage, setTime, lang }: { stage: Stage; setTime: SetTime; lang: Locale },
): Promise<{ setup: ScreenSetup; office: Office }> {
  const t = translator(lang);
  const office: Office =
    shop === "cafe"
      ? await stageCafe(stage.hubUrl, setTime)
      : await stageRetail(stage.hubUrl, setTime);
  const owner = shop === "cafe" ? OWNER : RETAIL_OWNER;

  const pos = (name: string, shift: boolean) => async (page: Page) => {
    await joinHub(page, await pairingCode(office), name);
    await typePin(page, owner.pin);
    await page.getByTestId("staff-menu").waitFor({ timeout: 30_000 });
    if (!shift) return;
    await page.getByTestId("staff-menu").click();
    await page.getByTestId("shift").click();
    await page.getByTestId("opening-float").fill("200");
    await page.getByTestId("open-shift").click();
    await page.getByTestId("shift-done").click();
  };

  const setup: ScreenSetup = {
    tablet: pos(shop === "cafe" ? "Counter" : "Till 1", true),
    phone: pos(shop === "cafe" ? "Waiter phone" : "Till 2", true),
    office: async (page) => {
      await page.goto(`${HUB_ADDRESS}/`);
      const answer = await page.request.post(`${HUB_ADDRESS}/api/session`, {
        headers: { "x-openkedai-api": "2" },
        data: { email: owner.email, password: owner.password },
      });
      if (!answer.ok()) throw new Error(`Signing in to the back office: ${answer.status()}`);
      await page.goto(`${HUB_ADDRESS}/`);
    },
    kds: async (page) => {
      await page.goto(`${HUB_ADDRESS}/kds`);
      await page.getByTestId("kds-code").fill(await pairingCode(office));
      await page.getByRole("button", { name: t("kds.pair.submit") }).click();
      await page.getByTestId("kds-station").filter({ hasText: "Kitchen" }).click();
      await page.getByTestId("kds-ticket").first().waitFor({ timeout: 20_000 });
    },
  };
  return { setup, office };
}
