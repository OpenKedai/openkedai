/**
 * Keyboard barcode scanners in the POS web smoke (M15 Part 3), run inside the retail flow
 * (`web-smoke-retail.mjs`) once its cart holds 2 × Biskut Kelapa. With no field focused: a code
 * typed fast with Enter adds the item, the same typed slowly lands in the search and adds nothing,
 * an unknown code says so; a fast scan into the focused search still adds the item. Then Settings →
 * Scanner, where the test line shows the code read. Screenshots: `<size>-scanner-*`.
 */

/** The retail sample goods' second code (Biskut Kelapa). */
const BISCUITS = "0400000000022";
const UNKNOWN = "4006381333931";

const visible = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();

/** Nothing focused, as at a till where nobody has touched a field. */
const blur = (page) => page.evaluate(() => document.activeElement?.blur?.());

/** A keyboard scanner: every key a few milliseconds apart, then Enter. */
async function scan(page, code, delay = 5) {
  await page.keyboard.type(code, { delay });
  await page.waitForTimeout(delay);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
}

/** Runs the scanner steps; pushes what went wrong onto `problems`. */
export async function scannerFlow(page, { shot, problems, narrow, cartText }) {
  const search = visible(page, "register-search");

  await blur(page);
  await scan(page, BISCUITS);
  if (!(await cartText(page, narrow)).includes("3 × Biskut Kelapa"))
    problems.push("a fast keyboard scan with nothing focused didn't add Biskut Kelapa");
  await shot("scanner-1-scanned");

  // A person typing the same digits, 150 ms apart: into the search, nothing added.
  await blur(page);
  await scan(page, BISCUITS, 150);
  if ((await search.inputValue()) !== BISCUITS)
    problems.push(`slow typing put "${await search.inputValue()}" in the search, not the code`);
  if (!(await cartText(page, narrow)).includes("3 × Biskut Kelapa"))
    problems.push("slow typing with Enter added an item");
  await shot("scanner-2-typed");
  await search.fill("");

  // An unknown code from the scanner says so.
  await blur(page);
  await scan(page, UNKNOWN);
  await visible(page, "scan-notice").waitFor();
  if (
    !(await visible(page, "scan-notice").textContent()).includes(`No item has barcode ${UNKNOWN}`)
  )
    problems.push("a keyboard scan of an unknown code didn't name the code");
  await shot("scanner-3-unknown");
  await visible(page, "scan-notice-close").click();

  // A scan into the focused search goes in as text, and its Enter sends it: one more.
  await search.focus();
  await scan(page, BISCUITS);
  if (!(await cartText(page, narrow)).includes("4 × Biskut Kelapa"))
    problems.push("a scan into the focused search didn't add Biskut Kelapa");
  if ((await search.inputValue()) !== "") problems.push("the search kept the scanned code");

  // Settings → Scanner: the test line shows the code read, and its timing.
  await page.getByTestId("staff-menu").click();
  await page.getByTestId("settings").click();
  await page.getByText("Scanner", { exact: true }).click();
  await page.getByTestId("scanner-settings").waitFor();
  await page.getByText("Nothing scanned yet.").waitFor();
  await page.waitForTimeout(500); // the staff menu's sheet fades away
  await shot("scanner-4-settings");
  await blur(page);
  await scan(page, BISCUITS);
  const last = await page.getByTestId("scanner-last").textContent();
  if (last !== `Read: ${BISCUITS}`) problems.push(`the scanner's test line says "${last}"`);
  await shot("scanner-5-settings-read");
  await page.getByText("Back", { exact: true }).click();
  await search.waitFor();
  if (!(await cartText(page, narrow)).includes("4 × Biskut Kelapa"))
    problems.push("the scan in Settings reached the register");
}
