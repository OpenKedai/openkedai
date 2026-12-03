import { type TaxCode, taxCodeName } from "@openkedai/core";
import {
  createTranslator,
  INTL_TAGS,
  isLocale,
  type Locale,
  matchLocale,
  type Translate,
} from "@openkedai/i18n";
import { useSyncExternalStore } from "react";

/** Each browser keeps its own language (ADR 0021); the hub doesn't store it. */
const STORAGE_KEY = "openkedai.language";

function saved(): Locale | undefined {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isLocale(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

let locale: Locale = saved() ?? matchLocale(navigator.languages ?? []) ?? "en";
let translate = createTranslator(locale);
const listeners = new Set<() => void>();
document.documentElement.lang = locale;

/** The back office's words in the chosen language. */
export const t: Translate = (key, params) => translate(key, params);

export function currentLocale(): Locale {
  return locale;
}

/** A tax code's name in the chosen language; the names come from the country pack (ADR 0006). */
export function taxName(code: Pick<TaxCode, "name" | "names">): string {
  return taxCodeName(code, locale);
}

/** The tag for dates and times in the chosen language, e.g. `ms-MY`. */
export function intlTag(): string {
  return INTL_TAGS[locale];
}

/** Whether someone chose a language in this browser (rather than it following the browser). */
export function chosenLocale(): boolean {
  return saved() !== undefined;
}

/**
 * Switches language at once, without reloading, and remembers it in this browser unless
 * `remember` is false (a kitchen screen following the shop's kitchen language).
 */
export function setLocale(next: Locale, remember = true): void {
  if (next === locale) return;
  locale = next;
  translate = createTranslator(next);
  document.documentElement.lang = next;
  if (remember) {
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private windows may refuse; the choice still lasts until the page closes.
    }
  }
  for (const listener of listeners) listener();
}

/** The chosen language; components using it re-render when it changes. */
export function useLocale(): Locale {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => locale,
  );
}
