/*
 * Runs before the page's first frame (a plain script in <head>, allowed by script-src 'self'):
 * puts the theme chosen in this browser on <html>, so a stored choice never flashes the other
 * theme. Without a choice, the page keeps the data-theme its HTML carries (the kitchen display:
 * dark, the customer display: light) or none (the back office: the device's). src/lib/theme.ts
 * stores the choice and must agree with this file (src/lib/theme.test.ts runs both).
 */
(() => {
  const script = document.currentScript;
  let choice = null;
  try {
    choice = localStorage.getItem(script.getAttribute("data-key"));
  } catch {
    // Storage refused (a private window): the default stands.
  }
  if (choice === "light" || choice === "dark") {
    document.documentElement.setAttribute("data-theme", choice);
  } else if (choice === "system") {
    document.documentElement.removeAttribute("data-theme");
  }
})();
