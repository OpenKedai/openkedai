import { isLocale, LOCALE_NAMES, LOCALES } from "@openkedai/i18n";
import { setLocale, t, useLocale } from "../lib/i18n";
import { Field, Select } from "./controls";

/** The back office's language, switched at once; each language named in itself. */
export function LanguageSelect({ hint = false }: { hint?: boolean }) {
  const locale = useLocale();
  return (
    <Field label={t("office.language")} {...(hint && { hint: t("office.language.hint") })}>
      {(id) => (
        <Select
          id={id}
          value={locale}
          onChange={(e) => isLocale(e.target.value) && setLocale(e.target.value)}
        >
          {LOCALES.map((option) => (
            <option key={option} value={option} lang={option}>
              {LOCALE_NAMES[option]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
