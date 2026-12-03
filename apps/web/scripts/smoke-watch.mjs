/**
 * Watches a smoke test's page: a script error or anything the hub's Content-Security-Policy
 * refuses is a failure; other console errors (a refused request the test makes on purpose, the
 * hub going away) are listed at the end for a person to read. Call before the page's first goto.
 */
export const consoleErrors = [];

const CSP = "csp-violation:";

export async function watchPage(page, label, problems) {
  // Chrome doesn't always log a refusal (an `eval` caught by the page): listen for the event too.
  await page.addInitScript((prefix) => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(
        `${prefix} ${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}`,
      );
    });
  }, CSP);
  page.on("pageerror", (error) => problems.push(`${label}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (text.startsWith(CSP) || /Content Security Policy/i.test(text)) {
      problems.push(`${label}: CSP: ${text}`);
    } else consoleErrors.push(`${label} ${page.url()}: ${text}`);
  });
}
