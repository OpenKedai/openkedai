/**
 * The QR ordering part of the back office smoke test (ADR 0028), run after the kitchen display
 * steps: the owner switches QR ordering on, a guest's phone opens table 5's QR, orders in a
 * browser, the POS (a paired device, by HTTP) accepts it, and the kitchen display shows it.
 * Then the language, the pause switch, and a forged code.
 */
import { join } from "node:path";
import { watchPage } from "./smoke-watch.mjs";

/** The https:// address the hub is told it has; the smoke test opens the same codes on `base`. */
export const GUEST_PUBLIC_URL = "https://qr.example.test";

export async function guestFlow({
  colorScheme,
  page,
  nav,
  shot,
  call,
  base,
  shots,
  name,
  problems,
  waiter,
  kds,
  kdsShot,
}) {
  await nav("QR ordering");
  await page.getByRole("heading", { name: "QR ordering" }).waitFor();
  // The box follows the hub's answer, so it changes a moment after the click.
  await page.getByLabel("Take orders by QR code").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("checkbox", { name: "Take orders by QR code", checked: true }).waitFor();
  await page.getByTestId("guest-table").first().waitFor();
  await shot("20-qr-ordering");
  // Print all prints only the table cards.
  await page.emulateMedia({ media: "print" });
  const printed = await page.evaluate(() => ({
    card: getComputedStyle(document.querySelector(".qr-sheet svg")).visibility,
    nav: getComputedStyle(document.querySelector("nav")).visibility,
  }));
  if (printed.card !== "visible" || printed.nav !== "hidden")
    problems.push(`printing the QR cards: ${JSON.stringify(printed)}`);
  await shot("20b-qr-print");
  await page.emulateMedia({ media: "screen" });
  const href = await page.getByTestId("guest-table-link").first().getAttribute("href");
  if (!href?.startsWith(`${GUEST_PUBLIC_URL}/guest/#`)) problems.push(`table QR address ${href}`);
  const url = href.replace(GUEST_PUBLIC_URL, base);

  /** Changes a QR ordering setting as the signed-in owner (the page's cookie). */
  const ownerSets = async (settings) => {
    const answer = await page.request.post(`${base}/api/admin/guest`, {
      headers: { "x-openkedai-api": "2" },
      data: { enabled: true, ...settings },
    });
    if (!answer.ok()) problems.push(`QR ordering settings: ${answer.status()}`);
  };

  // A guest's phone, in its own browser context: no back office cookie.
  const phoneContext = await page
    .context()
    .browser()
    .newContext({
      viewport: { width: 390, height: 844 },
      locale: "en-GB",
      reducedMotion: "reduce",
      colorScheme,
    });
  const phone = await phoneContext.newPage();
  const phoneShot = (step) =>
    phone.screenshot({ path: join(shots, `${name}-${step}.png`), fullPage: true });
  await watchPage(phone, "guest page", problems);
  phone.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy|Refused to/.test(message.text()))
      problems.push(`guest page CSP: ${message.text()}`);
  });
  try {
    const response = await phone.goto(url);
    const csp = response.headers()["content-security-policy"] ?? "";
    if (!csp.includes("default-src 'none'")) problems.push(`guest page CSP header: ${csp}`);
    if (response.headers()["set-cookie"]) problems.push("the guest page set a cookie");
    await phone.getByRole("heading", { name: "Kedai Kopi Aminah" }).waitFor();
    await phone.getByText("Table 5").waitFor();
    await phoneShot("21-guest-menu");

    await phone.getByTestId("guest-item").filter({ hasText: "Nasi Lemak" }).click();
    const sheet = phone.getByRole("dialog", { name: "Nasi Lemak" });
    await sheet.getByLabel("Telur mata").check();
    await sheet.getByLabel("Note for the kitchen").fill("Kurang pedas");
    await phoneShot("22-guest-item");
    await sheet.getByRole("button", { name: /Add to order/ }).click();
    await phone.getByRole("button", { name: /View order \(1\)/ }).click();
    await phoneShot("23-guest-cart");
    await phone.getByRole("button", { name: "Send to staff" }).click();
    await phone.getByTestId("guest-notice").waitFor();
    await phone.getByText("Waiting for staff").waitFor();
    await phoneShot("24-guest-sent");

    // The POS accepts it; the kitchen display shows it.
    const status = await call("GET", "/api/guest", undefined, waiter.deviceToken);
    const [request] = status.waiting;
    if (request?.tableName !== "5" || request.lines[0]?.note !== "Kurang pedas") {
      problems.push(`the POS didn't get the request: ${JSON.stringify(status.waiting)}`);
    } else {
      const sentAt = Date.now();
      await call(
        "POST",
        `/api/guest/requests/${request.id}/accept`,
        { staffId: "smoke-staff" },
        waiter.deviceToken,
      );
      await kds.getByTestId("kds-ticket").filter({ hasText: "Nasi Lemak" }).first().waitFor();
      if (Date.now() - sentAt > 1500) problems.push(`the QR order took ${Date.now() - sentAt} ms`);
      await kdsShot("25-kds-qr-order");
    }
    await phone.reload();
    await phone.getByText("Confirmed").waitFor();

    // With auto-accept on, the next order at the now open table is confirmed at once, and the
    // notice says so.
    await ownerSets({ autoAccept: true });
    await phone.getByTestId("guest-item").filter({ hasText: "Roti Canai" }).click();
    await phone
      .getByRole("dialog", { name: "Roti Canai" })
      .getByRole("button", { name: /Add to order/ })
      .click();
    await phone.getByRole("button", { name: /View order \(1\)/ }).click();
    await phone.getByRole("button", { name: "Send to staff" }).click();
    await phone.getByText("Sent. Your order is confirmed.").waitFor();
    await phoneShot("25b-guest-auto-accepted");
    await ownerSets({ autoAccept: false });

    // In Malay, chosen on the phone.
    await phone.getByLabel("Language").selectOption("ms");
    await phone.getByText("Meja 5").waitFor();
    await phone.getByText("Disahkan").first().waitFor();
    await phoneShot("26-guest-malay");

    // The owner pauses QR orders from the POS: the phone says so.
    await call("POST", "/api/guest/pause", { paused: true }, waiter.deviceToken);
    await phone.reload();
    await phone
      .getByText("Pesanan melalui telefon dihentikan sementara", { exact: false })
      .waitFor();
    await phoneShot("27-guest-paused");
    await call("POST", "/api/guest/pause", { paused: false }, waiter.deviceToken);

    // A forged code finds nothing.
    await phone.goto(`${base}/guest/#${"A".repeat(22)}`);
    await phone.getByText("Kod QR ini tidak berfungsi", { exact: false }).waitFor();
    await phoneShot("28-guest-forged");
  } finally {
    await phoneContext.close();
  }
}
