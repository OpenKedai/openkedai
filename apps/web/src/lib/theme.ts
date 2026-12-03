import { useSyncExternalStore } from "react";

/**
 * Light, dark, or whatever the device says. Each browser keeps its own choice, like its language
 * (ADR 0021); the hub stores nothing. public/theme.js applies a stored choice before the first
 * frame; this module stores it and switches at once.
 */
export type ThemeChoice = "system" | "light" | "dark";
export const THEME_CHOICES: readonly ThemeChoice[] = ["system", "light", "dark"];

/** Where a page keeps its choice, and what it shows until someone chooses. */
export type ThemePage = { key: string; fallback: ThemeChoice };

/** The back office follows the device. */
export const BACK_OFFICE_THEME: ThemePage = { key: "openkedai.theme", fallback: "system" };
/**
 * The kitchen display is dark until changed on the screen: kitchens are dim and a white screen
 * glares, the age colours stand out best on dark, and a kitchen tablet's own setting is seldom
 * chosen with the kitchen in mind.
 */
export const KITCHEN_THEME: ThemePage = { key: "openkedai.kds.theme", fallback: "dark" };
/**
 * The customer display is light until staff choose otherwise: it faces customers, and it should
 * not flip with a tablet's night mode at sunset unless staff chose "Same as the device".
 */
export const DISPLAY_THEME: ThemePage = { key: "openkedai.display.theme", fallback: "light" };

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "system" || value === "light" || value === "dark";
}

/** The `data-theme` a choice puts on <html>: none follows the device. */
export function themeAttribute(choice: ThemeChoice): "light" | "dark" | null {
  return choice === "system" ? null : choice;
}

function stored(page: ThemePage): ThemeChoice | undefined {
  try {
    const value = localStorage.getItem(page.key);
    return isThemeChoice(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** This browser's choice for the page, or the page's default. */
export function themeChoice(page: ThemePage): ThemeChoice {
  return stored(page) ?? page.fallback;
}

const listeners = new Set<() => void>();

/** Switches at once and remembers the choice in this browser. */
export function setTheme(page: ThemePage, choice: ThemeChoice): void {
  try {
    localStorage.setItem(page.key, choice);
  } catch {
    // Private windows may refuse; the choice still lasts until the page closes.
  }
  applyTheme(choice);
  for (const listener of listeners) listener();
}

/** Puts a choice on <html> and gives the browser's bar the page's colour. */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  const attribute = themeAttribute(choice);
  if (attribute) root.setAttribute("data-theme", attribute);
  else root.removeAttribute("data-theme");
  const surface = getComputedStyle(root).getPropertyValue("--ok-surface").trim();
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');
  if (meta && surface) meta.content = surface;
}

/** The page's current choice; components using it re-render when it changes. */
export function useTheme(page: ThemePage): ThemeChoice {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => themeChoice(page),
  );
}
