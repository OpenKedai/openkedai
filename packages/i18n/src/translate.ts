import { en, type MessageKey } from "./catalogs/en";
import { ms } from "./catalogs/ms";
import { zhHans } from "./catalogs/zh-hans";
import type { Locale } from "./locales";

export type Catalog = Record<MessageKey, string>;
export type Params = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: Params) => string;

const catalogs: Record<Locale, Catalog> = { en, ms, "zh-Hans": zhHans };

/**
 * Returns `t(key, params)` for a locale. `{name}` placeholders are replaced from
 * `params`; a message missing from a catalog (a plugin's, say) falls back to
 * English.
 */
export function createTranslator(locale: Locale): Translate {
  const catalog: Partial<Catalog> = catalogs[locale];
  return (key, params) => fill(catalog[key] ?? en[key], params);
}

function fill(message: string, params: Params | undefined): string {
  if (!params) return message;
  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/**
 * Receipt labels in two languages, "Total / Jumlah" (ADR 0021). A label followed by one value
 * gets both languages with the value once: "Receipt / Resit K1-0042". Other messages with values
 * stay in the first language, so amounts and numbers aren't printed twice; so do messages that
 * read the same in both.
 */
export function bilingual(first: Translate, second: Translate): Translate {
  return (key, params) => {
    const one = first(key, params);
    if (params && Object.keys(params).length > 0) {
      const label = labelBefore(first(key));
      const other = labelBefore(second(key));
      if (!label || !other || label.name !== other.name || label.text === other.text) return one;
      return `${label.text} / ${second(key, params)}`;
    }
    const other = second(key);
    return other === one ? one : `${one} / ${other}`;
  };
}

/** "Served by {name}" → { text: "Served by", name: "name" }; undefined for any other shape. */
function labelBefore(message: string): { text: string; name: string } | undefined {
  const match = /^([^{}]*?)[\s:：]*\{(\w+)\}$/.exec(message);
  const text = match?.[1]?.trim();
  return text && match?.[2] ? { text, name: match[2] } : undefined;
}
