/**
 * Design tokens for the POS app. Large touch targets for busy counters. Colours are "Kopi amber"
 * (the brand's palette): cream paper, coffee-brown text, amber for the main action and pandan
 * green for paid and success. Red stays for voids and errors.
 *
 * Colours are roles with a light and a dark value.
 * Screens never name a colour: they take their styles from `makeStyles` and their loose colours
 * (a spinner, a placeholder) from `useColors` in `./use-theme`, which give the current theme's
 * (src/ui/theme.test.ts fails on a colour written anywhere else). The light values are the
 * colours the app had before the dark theme; the dark ones mirror the back office's
 * (apps/web/src/theme.css), so the till and the back office look like one product in both.
 */

export type Scheme = "light" | "dark";

/** What a device was told to look like: one theme, or whatever the device's own setting says. */
export type ThemeChoice = Scheme | "system";

export const THEME_CHOICES: readonly ThemeChoice[] = ["system", "light", "dark"];

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "system" || value === "light" || value === "dark";
}

const light = {
  /** The page behind everything (cream / dark roast). */
  background: "#FFF8EB",
  /** Cards, tiles, fields, the cart and secondary buttons: one step up from the page. */
  surface: "#FFFFFF",
  /** Sheets and anything else that floats over the screen: a further step up in dark. */
  overlay: "#FFFFFF",
  /** A quiet fill: segmented controls' track, disabled filled buttons, the info strip. */
  surfaceMuted: "#F5EBDB",
  /** The chosen segment of a segmented control, on `surfaceMuted`. */
  selected: "#FFFFFF",
  /** Lines: card edges, dividers. */
  border: "#EADBC4",
  /** The edge of a text field (stronger in dark, where a field must not vanish into its card). */
  control: "#EADBC4",
  text: "#2B1A10",
  textMuted: "#6B5444",
  primary: "#B45309",
  /** Text on `primary`. */
  primaryText: "#FFFFFF",
  /** A pale amber fill: chosen chips, highlights, the warning strip, a table being ordered at. */
  primarySoft: "#FEF3C7",
  /** Red in text and lines: errors, voids, a bill printed. */
  danger: "#B91C1C",
  /** A red button's fill, and its text. */
  dangerFill: "#B91C1C",
  onDanger: "#FFFFFF",
  dangerSoft: "#FEE2E2",
  /** Green in text and lines: paid, saved, success. */
  success: "#2F7D4F",
  successSoft: "#E3F1E8",
  /** A switch: its track when off, and its thumb (white in both themes, as the systems' are). */
  track: "#EADBC4",
  thumb: "#FFFFFF",
  /** Behind a sheet, over the screen. */
  scrim: "rgba(28,19,13,0.4)",
  /** Android's ripple on a plain button, and on a filled (amber or red) one. */
  ripple: "rgba(43,26,16,0.12)",
  rippleOnFill: "rgba(255,255,255,0.3)",
  /** Behind and in a QR code or barcode: black on white in both themes, so it scans. */
  paper: "#FFFFFF",
  paperInk: "#2B1A10",
  /** Behind the camera's picture before it starts, and the hint over it: dark in both themes. */
  camera: "#2B1A10",
  onCamera: "#FFFFFF",
} as const;

export type Palette = { readonly [Role in keyof typeof light]: string };

const dark: Palette = {
  background: "#1C130D",
  surface: "#2A1D14",
  overlay: "#34261B",
  surfaceMuted: "#3D2B1F",
  selected: "#4A3626",
  border: "#3D2B1F",
  control: "#8A7461",
  text: "#F5EBDD",
  textMuted: "#C4B09B",
  primary: "#F59E0B",
  primaryText: "#1C130D",
  primarySoft: "#4A2E10",
  danger: "#F87F7F",
  dangerFill: "#B91C1C",
  onDanger: "#FFFFFF",
  dangerSoft: "#4A1C19",
  success: "#4ADE80",
  successSoft: "#1A3A25",
  track: "#8A7461",
  thumb: "#FFFFFF",
  scrim: "rgba(0,0,0,0.6)",
  ripple: "rgba(245,235,221,0.16)",
  rippleOnFill: "rgba(28,19,13,0.2)",
  paper: "#FFFFFF",
  paperInk: "#2B1A10",
  camera: "#2B1A10",
  onCamera: "#FFFFFF",
};

export const palettes: Readonly<Record<Scheme, Palette>> = { light, dark };

/**
 * The white margin added around a shop's QR image on a dark screen (none in light, where the
 * page is already light enough to be its quiet zone).
 */
export function quietZone(scheme: Scheme): number {
  return scheme === "dark" ? space.xl : 0;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 6, md: 10, lg: 14 } as const;

export const font = {
  small: 13,
  body: 16,
  large: 18,
  title: 22,
  hero: 32,
} as const;

/** Minimum height for anything tappable. */
export const touch = 48;

/** The least a smaller control (a phone's toolbar button, a chip) may be: Apple's 44 pt. */
export const touchSmall = 44;

/** Width at which the register shows products and the order side by side. */
export const WIDE_BREAKPOINT = 768;
