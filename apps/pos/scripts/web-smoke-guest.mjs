/**
 * QR orders on the POS (ADR 0028), part of the hub-mode smoke test: the owner switches QR
 * ordering on in the back office, guests' phones send requests (plain HTTP, as the guest page
 * does), the tablet accepts one and the phone rejects another, at both layouts.
 */

/** The https:// address the hub is told it has; codes are opened on the hub's own port. */
export const GUEST_PUBLIC_URL = "https://qr.example.test";

export async function guestFlow({ office, tablet, mobile, shot, problems, hubPort }) {
  const hub = `http://127.0.0.1:${hubPort}`;
  const admin = (path, body) =>
    office.evaluate(
      async ([path, body]) => {
        const response = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json", "x-openkedai-api": "2" },
          body: JSON.stringify(body),
        });
        return response.json();
      },
      [path, body],
    );
  await admin("/api/admin/tables", { areaId: null, name: "7" });
  const view = await admin("/api/admin/guest", { enabled: true });
  const url = view.tables?.find((row) => row.name === "7")?.url;
  if (!url?.startsWith(`${GUEST_PUBLIC_URL}/guest/#`)) {
    problems.push(`QR ordering didn't switch on: ${JSON.stringify(view)}`);
    return;
  }
  const code = url.split("#")[1];
  const guest = async (method, path, body) => {
    const response = await fetch(`${hub}/guest/api${path}`, {
      method,
      headers: { "x-guest-code": code, ...(body && { "content-type": "application/json" }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    return response.json();
  };
  const menu = await guest("GET", "/menu");
  const roti = menu.products.find((product) => product.name === "Roti Canai");
  const send = (note) =>
    guest("POST", "/requests", {
      lines: [{ productId: roti.id, modifierIds: [], quantity: 2, note }],
    });

  // The tablet hears of the request and accepts it.
  await send("Garing sikit");
  await tablet.getByText("Back", { exact: true }).click();
  const tabletButton = tablet.getByTestId("qr-orders-button").filter({ hasText: "QR orders (1)" });
  await tabletButton.waitFor({ timeout: 15_000 });
  await tabletButton.click();
  await tablet.getByTestId("qr-request").waitFor();
  await tablet.getByText("Garing sikit").waitFor();
  await shot(tablet, "11a-qr-orders");
  await tablet.getByTestId("qr-accept").click();
  await tablet.getByText("Accepted and sent to the kitchen.").waitFor();
  await tablet.getByText("No QR orders waiting.").waitFor();
  await shot(tablet, "11b-qr-accepted");
  await tablet.getByText("Done", { exact: true }).click();

  // In iPad portrait the register's top bar has QR orders as well: the table number field must
  // stay clear of every button (QR orders (0) once covered it on an iPad).
  await tablet.setViewportSize({ width: 834, height: 1194 });
  await tablet.getByTestId("table-number").waitFor();
  await tablet.waitForTimeout(300);
  await shot(tablet, "11b2-register-portrait");
  const field = await tablet.getByTestId("table-number").boundingBox();
  for (const button of await tablet.getByRole("button").all()) {
    const box = await button.boundingBox();
    if (!field || !box) continue;
    const overlaps =
      box.x < field.x + field.width &&
      field.x < box.x + box.width &&
      box.y < field.y + field.height &&
      field.y < box.y + box.height;
    if (overlaps) {
      problems.push(`in iPad portrait, "${await button.innerText()}" covers the table number`);
    }
  }
  await tablet.setViewportSize({ width: 1194, height: 834 });

  // The phone sees the next one and rejects it, asking once more on the card.
  await send("");
  await mobile.getByTestId("new-order").click();
  const phoneButton = mobile
    .locator('[data-testid="qr-orders-button"]:visible')
    .filter({ hasText: "QR orders (1)" });
  await phoneButton.waitFor({ timeout: 15_000 });
  await phoneButton.click();
  await mobile.getByTestId("qr-request").waitFor();
  await shot(mobile, "11c-qr-on-phone");
  await mobile.getByTestId("qr-reject").click();
  await mobile.getByTestId("qr-reject-confirm").click();
  await mobile.getByText("No QR orders waiting.").waitFor();
  const table = await guest("GET", "/table");
  const statuses = table.requests?.map((request) => request.status).join(",");
  if (statuses !== "accepted,rejected") problems.push(`guest requests are ${statuses}`);

  // A code per party: table 7 still has the accepted order open, so the POS asks whether these
  // are the same guests. New guests get their own party; the code shows on screen (no printer).
  await admin("/api/admin/guest", { enabled: true, codes: "sitting" });
  await mobile.getByTestId("qr-print-code").click({ timeout: 15_000 });
  await mobile.getByText("7", { exact: true }).click();
  await mobile.getByTestId("qr-new-guests").waitFor({ timeout: 15_000 });
  await shot(mobile, "11d-qr-same-or-new-guests");
  await mobile.getByTestId("qr-new-guests").click();
  await mobile.getByTestId("qr-table-code").waitFor();
  await shot(mobile, "11e-qr-new-guests-code");
  await mobile.getByText("Done", { exact: true }).last().click();

  // A second group's order at table 7 (here from the phone's register): the question then lists
  // each open order with its own total and time, not one sum.
  await mobile.getByText("Done", { exact: true }).click();
  await mobile.getByTestId("table-number").fill("7");
  await mobile.getByTestId("product-Roti Canai").click();
  await mobile.getByTestId("item-add").click();
  await mobile.getByRole("button", { name: "New order", exact: true }).click();
  await mobile.locator('[data-testid="qr-orders-button"]:visible').click();
  await mobile.getByTestId("qr-print-code").click();
  await mobile.getByText("7", { exact: true }).click();
  await mobile.getByText("Table 7 still has 2 open orders:").waitFor({ timeout: 15_000 });
  const lines = await mobile.getByTestId("qr-open-order").count();
  if (lines !== 2) problems.push(`the new-guests question lists ${lines} open orders, not 2`);
  await shot(mobile, "11f-qr-two-open-orders");
  await mobile.getByText("Done", { exact: true }).last().click();
  await admin("/api/admin/guest", { enabled: true, codes: "table" });
  await mobile.getByText("Done", { exact: true }).click();

  // Back where the rest of the test expects them: the tablet in Settings → Hub.
  await tablet.getByTestId("staff-menu").click();
  await tablet.getByTestId("settings").click();
  await tablet.getByText("Hub", { exact: true }).click();
}
