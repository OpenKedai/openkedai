/**
 * The screenshots in the public docs (docs/images/<lang>/<name>.jpg), made from the real apps: a
 * real hub on a temporary data folder, a made-up café and a made-up shop staged on it, and the POS
 * app's web export, the back office, the kitchen display and the guest page driven in Chromium on
 * a fixed day (Friday 13 November 2026, a quarter to twelve in Kuala Lumpur), with fixed sample
 * data. A re-run gives the same picture unless the app changed, and says which images changed.
 *
 * What each image shows, at what size and how to get there is the table in
 * scripts/docs-shots/manifest.ts (and manifest-retail.ts).
 *
 * Needs, built from this checkout (the script builds nothing):
 *
 *   pnpm build                                     # the hub and the back office
 *   cd apps/pos && CI=1 npx expo export --platform web --output-dir ../../.docs-shots/pos-web
 *
 * and Playwright's Chromium on the machine, as for the smoke tests (Playwright is not a
 * dependency). Then:
 *
 *   pnpm docs-shots                    # every image, in English
 *   pnpm docs-shots --only kds-tickets,office-kitchen
 *   pnpm docs-shots --lang ms          # docs/images/ms/… (for when the docs are translated)
 *   pnpm docs-shots --list             # the table, without running anything
 *
 * Options: `--pos-web <dir>` for another web export (default .docs-shots/pos-web, else
 * apps/pos/.smoke/web from the POS smoke test).
 *
 * Adding a screenshot after a new screen lands:
 *
 * 1. Add an entry to the manifest: a name, the shop (café or retail), the screen (tablet, phone,
 *    office, kds or guest) and the steps from the register, the back office or a fresh page to
 *    the screen. If the screen needs data the shop doesn't have yet, add it to the staging in
 *    docs-shots/cafe.ts or retail.ts.
 * 2. Rebuild (above) and run `pnpm docs-shots --only <name>`. Look at the image.
 * 3. Put it in the guide: `![What it shows](images/en/<name>.jpg)`, from a page in docs/ (one
 *    level down, `../images/en/<name>.jpg`). The docs export publishes only images a page uses.
 *
 * Refreshing after the apps change: rebuild, run `pnpm docs-shots`, and look at the images it
 * lists as changed (git diff shows them too); commit those that changed for a reason.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { isLocale, type Locale } from "@openkedai/i18n";
import { at, sceneNow, setNow, setScene, TIME_ZONE, useRealDate } from "./docs-shots/clock.ts";
import { type Shot, shots } from "./docs-shots/manifest.ts";
import type { Office } from "./docs-shots/office.ts";
import { prepare } from "./docs-shots/prepare.ts";
import { openScreens, SCREENS, translator } from "./docs-shots/screens.ts";
import { type Stage, startStage } from "./docs-shots/stage.ts";

const root = join(import.meta.dirname, "..");
// The staged devices write times in the shop's own time zone, as a device in Malaysia does.
process.env.TZ = TIME_ZONE;
const { values } = parseArgs({
  options: {
    only: { type: "string" },
    lang: { type: "string", default: "en" },
    "pos-web": { type: "string" },
    list: { type: "boolean", default: false },
  },
});
const asked = values.lang ?? "en";
if (!isLocale(asked)) throw new Error(`--lang is en, ms or zh-Hans, not ${asked}`);
const lang: Locale = asked;

for (const [index, shot] of shots.entries()) {
  if (shots.findIndex((other) => other.name === shot.name) !== index)
    throw new Error(`Two screenshots are called ${shot.name}`);
  if (!/^[a-z0-9-]+$/.test(shot.name)) throw new Error(`${shot.name}: use a-z, 0-9 and -`);
  if (shot.theme && !shot.fresh) throw new Error(`${shot.name}: a theme needs fresh: true`);
}
const wanted = values.only?.split(",").map((name) => name.trim());
const unknown = wanted?.filter((name) => !shots.some((shot) => shot.name === name)) ?? [];
if (unknown.length > 0) throw new Error(`No screenshot called ${unknown.join(", ")} (see --list)`);
const chosen = shots.filter((shot) => !wanted || wanted.includes(shot.name));

if (values.list) {
  for (const shot of shots) {
    const screen = SCREENS[shot.screen];
    console.log(
      `${shot.name.padEnd(28)} ${shot.shop.padEnd(7)} ${shot.screen.padEnd(7)} ` +
        `${screen.width}×${screen.height}@${screen.scale}x  ${shot.guide}: ${shot.shows}`,
    );
  }
  process.exit(0);
}

const posWeb = [values["pos-web"], ".docs-shots/pos-web", "apps/pos/.smoke/web"]
  .filter((dir): dir is string => Boolean(dir))
  .map((dir) => join(root, dir))
  .find((dir) => existsSync(join(dir, "index.html")));
const missing = [
  ["apps/server/dist/main.js", "pnpm build"],
  ["apps/web/dist/index.html", "pnpm build"],
].filter(([file]) => !existsSync(join(root, file ?? "")));
if (missing.length > 0 || !posWeb) {
  console.error(
    "Build first (see the top of scripts/docs-shots.ts):\n" +
      [...missing.map(([file, how]) => `- ${file}: ${how}`)]
        .concat(posWeb ? [] : ["- the POS's web export: npx expo export (in apps/pos)"])
        .join("\n"),
  );
  process.exit(1);
}

const out = join(root, "docs", "images", lang);
mkdirSync(out, { recursive: true });
const failed = join(root, ".docs-shots", "failed");
const results: { shot: Shot; status: "new" | "changed" | "unchanged" | "failed"; note: string }[] =
  [];

for (const shop of ["cafe", "retail"] as const) {
  const todo = chosen.filter((shot) => shot.shop === shop);
  if (todo.length === 0) continue;
  console.log(`Staging the ${shop === "cafe" ? "café" : "shop"}…`);
  setNow(at("07:00"));
  const stage = await startStage({ posWeb, clock: at("07:00") });
  const setTime = async (time: string, options?: { ticking?: boolean }) => {
    setNow(at(time), options);
    await stage.setHubClock(at(time));
  };
  // After staging, only the scene's time moves: this process keeps the real clock (screens.ts).
  const setSceneTime = async (time: string) => {
    setScene(at(time));
    await stage.setHubClock(at(time));
  };
  try {
    const { setup, office } = await prepare(shop, { stage, setTime, lang });
    useRealDate();
    const screens = await openScreens({ stage, lang, setup });
    try {
      for (const shot of todo)
        results.push(await take(shot, screens, { stage, office }, setSceneTime));
    } finally {
      await screens.close();
    }
  } finally {
    await stage.close();
  }
}

async function take(
  shot: Shot,
  screens: Awaited<ReturnType<typeof openScreens>>,
  { stage, office }: { stage: Stage; office: Office },
  setTime: (time: string) => Promise<void>,
): Promise<(typeof results)[number]> {
  const file = join(out, `${shot.name}.jpg`);
  const shown = shot.at ?? "11:45";
  let lastError: unknown;
  // The POS's web build can time out a database call on a busy machine: one more try.
  for (let attempt = 1; attempt <= 2; attempt++) {
    let page: unknown;
    try {
      // A minute (or `lead` minutes) before the time on screen, so what the steps do happened
      // just before it.
      await setTime(minus(shown, shot.lead ?? 1));
      const target = shot.fresh
        ? await screens.fresh(shot.screen, { theme: shot.theme })
        : await screens.get(shot.screen);
      page = target;
      await screens.setClock(sceneNow());
      const steps = {
        page: target,
        t: translator(lang),
        lang,
        screens,
        hubUrl: stage.hubUrl,
        office,
      };
      await shot.steps(steps);
      // The time on screen, held while the picture is taken: two seconds before it, then run up
      // to it (so anything that ticks each second, like the kitchen display's timers, shows it)
      // and paused there.
      await target.clock.setSystemTime(at(shown) - 2000);
      await target.clock.pauseAt(at(shown));
      await target.waitForTimeout(500);
      const { width } = SCREENS[shot.screen];
      const image: Buffer = await target.screenshot({
        type: "jpeg",
        quality: 80,
        animations: "disabled",
        caret: "hide",
        scale: "device",
        ...(shot.height && { clip: { x: 0, y: 0, width, height: shot.height } }),
      });
      await target.clock.resume();
      await target.clock.setSystemTime(sceneNow());
      await shot.after?.(steps);
      await screens.closeFresh();
      const before = existsSync(file) ? readFileSync(file) : undefined;
      const status = !before ? "new" : before.equals(image) ? "unchanged" : "changed";
      if (status !== "unchanged") writeFileSync(file, image);
      const note = `${Math.round(image.length / 1024)} KB`;
      console.log(`  ${shot.name}: ${status} (${note})`);
      return { shot, status, note };
    } catch (error) {
      lastError = error;
      mkdirSync(failed, { recursive: true });
      // biome-ignore lint/suspicious/noExplicitAny: an untyped Playwright page
      await (page as any)
        ?.screenshot({ path: join(failed, `${shot.name}-${attempt}.png`) })
        .catch(() => {});
      await screens.closeFresh().catch(() => {});
      console.warn(`  ${shot.name}: try ${attempt} failed: ${firstLine(error)}`);
    }
  }
  return { shot, status: "failed", note: firstLine(lastError) };
}

function minus(time: string, minutes: number): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const total = h * 60 + m - minutes;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function firstLine(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
}

// The report: what changed, what failed, and images no guide uses yet.
const guides = readGuides();
const count = (status: string) => results.filter((r) => r.status === status).length;
console.log(
  `\n${results.length} screenshots in ${relative(root, out)}: ${count("changed")} changed, ` +
    `${count("new")} new, ${count("unchanged")} unchanged, ${count("failed")} failed.`,
);
for (const { shot, status, note } of results) {
  if (status === "changed" || status === "new" || status === "failed")
    console.log(`- ${status}: ${shot.name} (${note})`);
  if (!guides.includes(`images/${lang}/${shot.name}.jpg`))
    console.log(`- not in any guide yet: ${shot.name} (meant for ${shot.guide})`);
}
if (count("failed") > 0) {
  console.log(`Pictures of the failed steps are in ${relative(root, failed)}/.`);
  process.exit(1);
}

/** Every published page's text, to find the images they use. */
function readGuides(): string {
  const manifest = JSON.parse(readFileSync(join(root, "docs", "site.json"), "utf8")) as {
    sections: { pages: string[] }[];
  };
  return manifest.sections
    .flatMap((section) => section.pages)
    .filter((page) => !page.includes("*"))
    .map((page) => readFileSync(join(root, "docs", page), "utf8"))
    .join("\n");
}
