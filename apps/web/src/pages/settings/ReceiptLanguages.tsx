import { isLocale, LOCALE_NAMES, LOCALES, type Locale } from "@openkedai/i18n";
import { t } from "../../lib/i18n";
import { Field, Select } from "../../ui/controls";

export type ReceiptLanguageSettings = {
  receiptLanguage: Locale;
  receiptSecondLanguage: Locale | null;
  kitchenLanguage: Locale | null;
};

/** Which languages receipts and kitchen tickets print in (ADR 0021). */
export function ReceiptLanguages({
  value,
  onChange,
}: {
  value: ReceiptLanguageSettings;
  onChange: (changes: Partial<ReceiptLanguageSettings>) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <LanguageField
        label={t("office.settings.receiptLanguage")}
        value={value.receiptLanguage}
        onChange={(locale) => onChange({ receiptLanguage: locale ?? "en" })}
      />
      <LanguageField
        label={t("office.settings.receiptSecondLanguage")}
        hint={t("office.settings.receiptSecondLanguageHint")}
        value={value.receiptSecondLanguage}
        empty={t("office.settings.language.none")}
        onChange={(locale) => onChange({ receiptSecondLanguage: locale })}
      />
      <LanguageField
        label={t("office.settings.kitchenLanguage")}
        value={value.kitchenLanguage}
        empty={t("office.settings.language.sameAsReceipt")}
        onChange={(locale) => onChange({ kitchenLanguage: locale })}
      />
    </div>
  );
}

function LanguageField({
  label,
  hint,
  value,
  empty,
  onChange,
}: {
  label: string;
  hint?: string;
  value: Locale | null;
  empty?: string;
  onChange: (locale: Locale | null) => void;
}) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <Select
          id={id}
          value={value ?? ""}
          onChange={(e) => onChange(isLocale(e.target.value) ? e.target.value : null)}
        >
          {empty && <option value="">{empty}</option>}
          {LOCALES.map((locale) => (
            <option key={locale} value={locale} lang={locale}>
              {LOCALE_NAMES[locale]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
