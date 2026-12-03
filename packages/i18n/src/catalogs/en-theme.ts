/**
 * Choosing light or dark on the back office, the kitchen display, the customer display and the
 * POS app (whose Settings → Language says `theme.hintDevice`).
 */
export const enTheme = {
  "theme.label": "Theme",
  "theme.hint": "For this browser, like the language.",
  "theme.hintDevice": "For this device, like the language.",
  "theme.system": "Same as the device",
  "theme.light": "Light",
  "theme.dark": "Dark",
};

export type ThemeKey = keyof typeof enTheme;
