import { t } from "../lib/i18n";
import { BACK_OFFICE_THEME, isThemeChoice, setTheme, THEME_CHOICES, useTheme } from "../lib/theme";
import { Field, Select } from "./controls";

/** The back office's theme, switched at once and kept in this browser. */
export function ThemeSelect({ hint = false }: { hint?: boolean }) {
  const choice = useTheme(BACK_OFFICE_THEME);
  return (
    <Field label={t("theme.label")} {...(hint && { hint: t("theme.hint") })}>
      {(id) => (
        <Select
          id={id}
          value={choice}
          onChange={(e) =>
            isThemeChoice(e.target.value) && setTheme(BACK_OFFICE_THEME, e.target.value)
          }
        >
          {THEME_CHOICES.map((option) => (
            <option key={option} value={option}>
              {t(`theme.${option}`)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
