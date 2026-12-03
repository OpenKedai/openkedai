/**
 * Staff hours in the POS smoke test (ADR 0034): clocking in from the PIN pad without signing
 * in, the register's clock button, the Hours screen and its fix sheet, clocking out, and the
 * setting that asks staff to clock in before selling. Starts and ends on the PIN pad.
 */
export async function hoursFlow(page, { shot, problems }) {
  await page.getByTestId("clock-mode").click();
  await page.getByText("Enter your PIN to clock in or out").waitFor();
  for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
  await page.getByText(/^Aminah clocked in at \d\d:\d\d\.$/).waitFor();
  await shot("7e-clock-in-pin");

  for (const digit of "1234") await page.getByTestId(`pin-${digit}`).click();
  await page.getByTestId("product-Nasi Lemak").waitFor();
  await page.getByTestId("staff-menu").click();
  const label = await page.getByTestId("clock-status").textContent();
  if (!/^In since \d\d:\d\d$/.test(label ?? "")) problems.push(`staff menu says "${label}"`);
  await page.getByTestId("clock").click();
  await page.getByTestId("attendance-day").waitFor();
  await page.getByText("Clocked in", { exact: true }).waitFor();
  await shot("7f-hours");
  await page.getByTestId("add-time").click();
  await page.getByTestId("fix-time").waitFor();
  await page.waitForTimeout(400); // let the sheet finish sliding in
  await shot("7g-hours-fix");
  await page.getByText("Cancel", { exact: true }).click();
  await page.getByTestId("fix-time").waitFor({ state: "detached" });
  await page.getByTestId("clock-out").click();
  await page.getByTestId("clock-in").waitFor();
  if ((await page.getByText("Clocked in", { exact: true }).count()) > 0)
    problems.push("still clocked in after clocking out");
  await page.getByTestId("hours-done").click();

  // Clock-in before selling (off by default): the register asks for it, and one tap does it.
  await page.getByTestId("staff-menu").click();
  await page.getByTestId("settings").click();
  await page.getByText("Staff", { exact: true }).click();
  await page.getByTestId("clock-in-required").waitFor();
  await shot("7h-settings-staff");
  await page.getByTestId("clock-in-required").click();
  await page.getByText("Back", { exact: true }).click();
  await page.getByTestId("clock-in-bar").waitFor();
  await shot("7i-clock-in-required");
  await page.getByTestId("clock-in-bar").click();
  await page.getByTestId("clock-in-bar").waitFor({ state: "detached" });
  await page.getByTestId("staff-menu").click();
  await page.getByTestId("settings").click();
  await page.getByText("Staff", { exact: true }).click();
  await page.getByTestId("clock-in-required").click();

  await page.reload();
  await page.getByText("Enter your PIN").waitFor({ timeout: 30_000 });
}
