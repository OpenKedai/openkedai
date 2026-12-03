import { isLocale, LOCALE_NAMES, LOCALES } from "@openkedai/i18n";
import { setLocale, t, useLocale } from "../lib/i18n";

/** The page's language, each named in itself; remembered on this phone. */
export function LanguageButton() {
  const locale = useLocale();
  return (
    <select
      aria-label={t("guest.language")}
      value={locale}
      onChange={(event) => isLocale(event.target.value) && setLocale(event.target.value)}
      className="rounded-full border border-control bg-raised px-3 py-2 text-sm"
    >
      {LOCALES.map((option) => (
        <option key={option} value={option} lang={option}>
          {LOCALE_NAMES[option]}
        </option>
      ))}
    </select>
  );
}
