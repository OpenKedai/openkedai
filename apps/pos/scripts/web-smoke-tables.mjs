/**
 * The M10 part of the POS web smoke test (ADR 0025): set up tables, start an order from the
 * floor plan, give items seats, split the bill by seat, pay it part by part, refund part of
 * it, and free the table. Runs after the first flow's shift is closed, so it opens another.
 */
export async function tablesFlow(page, { shot, problems, narrow }) {
  await page.getByTestId("shift-done").click();
  await page.getByTestId("staff-menu").click();
  await page.getByTestId("settings").click();
  await page.getByText("Tables", { exact: true }).click();
  await page.getByText("Add area").click();
  await page.getByTestId("area-name").fill("Indoor");
  await page.getByTestId("area-save").click();
  for (const name of ["1", "2"]) {
    await page.getByText("Add table").click();
    await page.getByTestId("table-name").fill(name);
    await page.getByTestId("table-save").click();
    await page.getByTestId("table-save").waitFor({ state: "detached" });
  }
  // A second area, so the floor plan shows its area chips.
  await page.getByText("Add area").click();
  await page.getByTestId("area-name").fill("Patio");
  await page.getByTestId("area-save").click();
  await page.getByTestId("area-save").waitFor({ state: "detached" });
  await page.getByText("4 seats").first().waitFor();
  await shot("15-settings-tables");
  await page.getByText("Back", { exact: true }).click();

  // The floor plan: every table free; tap one to start its order.
  await page.locator(`[data-testid="tables"]:visible`).click();
  await page.getByTestId("table-1").waitFor();
  await shot("16-floor");
  await checkAreaChips(page, problems);
  await page.getByTestId("table-1").click();
  await page.getByText("Dine-in · Table 1").waitFor();
  await page.getByTestId("product-Nasi Lemak").click();
  await page.getByTestId("item-add").click();
  await page.getByTestId("product-Teh Tarik").click();
  await page.getByText("Kurang manis").click();
  await page.getByTestId("item-add").click();
  if (narrow) {
    await page.getByTestId("view-cart").click();
    await page.waitForTimeout(400);
  }
  // Seats: nasi lemak for seat 1, teh tarik for seat 2.
  for (const [item, seat] of [
    ["Nasi Lemak", "1"],
    ["Teh Tarik", "2"],
  ]) {
    await page.getByText(`1 × ${item}`).last().click();
    await page.getByRole("button", { name: seat, exact: true }).click();
    // Who sold the line (ADR 0034), on the same sheet.
    if (seat === "1") {
      await page.getByTestId("sold-by").getByText("Aminah").waitFor();
      await shot("17a-line-sold-by");
    }
    await page.getByText("Update", { exact: true }).click();
    await page.getByText(`Seat ${seat}`).last().waitFor();
  }
  await shot("17-seats");
  await page.getByTestId("order-actions").last().click();
  await page.getByTestId("action-split").waitFor();
  await page.waitForTimeout(400); // let the sheet finish sliding in
  await shot("18-order-actions");
  await page.getByText("Close", { exact: true }).last().click();
  await page.getByTestId("action-split").waitFor({ state: "detached" });

  // Charge: the shift was closed, so open another first.
  await page.getByTestId("charge").last().click();
  await page.getByTestId("checkout-open-shift").click();
  await page.getByTestId("opening-float").fill("100");
  await page.getByTestId("open-shift").click();
  await page.getByTestId("close-shift").waitFor();
  await page.getByTestId("shift-done").click();

  // Split by seat, then pay each seat's part by card.
  await page.getByTestId("checkout-split").click();
  await page.getByTestId("split-by-seats").click();
  await page.getByTestId("split-preview").waitFor();
  const preview = await page.getByTestId("split-preview").textContent();
  for (const expected of ["Part 1 · seat 1", "Part 2 · seat 2"]) {
    if (!preview.includes(expected)) problems.push(`split preview is missing ${expected}`);
  }
  await shot("19-split");
  await page.getByTestId("split-save").click();
  await page.getByTestId("parts").waitFor();
  await shot("20-parts");
  const card = page.locator(`[data-testid="method-card"]:visible`);
  const payCard = page.locator(`[data-testid="pay-card"]:visible`);
  await card.click();
  await payCard.click();
  await page.getByText("Part 1 is paid.").waitFor();
  await shot("21-part-paid");
  await card.click();
  await payCard.click();
  await page.getByTestId("receipt").waitFor();
  const receipt = await page.getByTestId("receipt").textContent();
  for (const expected of ["K1-T1-0003/2", "Seat 2, part 2 of 2", "Teh Tarik"]) {
    if (!receipt.includes(expected)) problems.push(`part receipt is missing ${expected}`);
  }
  await shot("22-part-receipt");

  // Refund the teh tarik: its own amount, tax and service charge.
  await page.getByTestId("refund").click();
  await page.getByText("Everything", { exact: true }).click();
  await page.getByTestId("refund-reason").fill("Too sweet");
  await shot("23-refund");
  await page.getByTestId("refund-confirm").click();
  await page.getByText(/^Refunded RM/).waitFor();

  // The table shows paid until someone marks it free.
  await page.getByTestId("new-order").click();
  await page.locator(`[data-testid="tables"]:visible`).click();
  await page.getByTestId("table-1").waitFor();
  if (!(await page.getByTestId("table-1").textContent()).includes("Paid")) {
    problems.push("table 1 isn't shown as paid");
  }
  await shot("24-floor-paid");
  await page.getByTestId("table-1").click();
  await page.getByTestId("mark-free").click();
  await page.getByTestId("mark-free").waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  if (!(await page.getByTestId("table-1").textContent()).includes("Free")) {
    problems.push("table 1 isn't free after marking it free");
  }
}

/**
 * The floor plan's area chips are one row of chip-sized buttons (on tablets they stretched to
 * a third of the screen's height).
 */
async function checkAreaChips(page, problems) {
  const areas = page.locator(`[data-testid="areas"]:visible`);
  for (const label of ["All", "Indoor", "Patio"]) {
    const chip = areas.getByRole("button", { name: label, exact: true });
    const box = await chip.boundingBox();
    if (!box) problems.push(`the floor plan has no "${label}" area chip`);
    else if (box.height > 56) {
      problems.push(`the floor plan's "${label}" chip is ${Math.round(box.height)} high`);
    }
  }
}
