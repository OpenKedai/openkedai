/** The languages OpenKedai speaks, in the order people choose from. */
export const LOCALES = ["en", "ms", "zh-Hans"] as const;

export type Locale = (typeof LOCALES)[number];

/** Each language's name in itself, so people find their own in any list. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  ms: "Bahasa Melayu",
  "zh-Hans": "简体中文",
};

/** The tag for `Intl` and `toLocaleString`, so dates read the Malaysian way in each language. */
export const INTL_TAGS: Record<Locale, string> = {
  en: "en-MY",
  ms: "ms-MY",
  "zh-Hans": "zh-Hans-MY",
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * The best of our languages for a list of language tags, most wanted first
 * (`navigator.languages`, or an `Accept-Language` header's tags): `ms-MY` →
 * `ms`, any Chinese → `zh-Hans`. Undefined when none of them is ours.
 */
export function matchLocale(tags: readonly string[]): Locale | undefined {
  for (const tag of tags) {
    const lower = tag.trim().toLowerCase();
    if (lower === "zh" || lower.startsWith("zh-")) return "zh-Hans";
    const base = lower.split("-")[0];
    if (base === "en" || base === "ms") return base;
  }
  return undefined;
}

/** The tags of an `Accept-Language` header, by their `q` weights. */
export function acceptLanguageTags(header: string | undefined): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part, index) => {
      const [tag = "", ...rest] = part.trim().split(";");
      const q = rest.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { tag: tag.trim(), weight: q ? Number(q.slice(2)) || 0 : 1, index };
    })
    .filter((entry) => entry.tag && entry.tag !== "*" && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .map((entry) => entry.tag);
}
