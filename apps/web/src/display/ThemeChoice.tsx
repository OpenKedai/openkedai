import { t } from "../lib/i18n";
import { DISPLAY_THEME, setTheme, THEME_CHOICES, useTheme } from "../lib/theme";

/**
 * The staff menu's theme row: Light (the default), Dark, or the device's. Three buttons rather
 * than a list, so a TV remote's arrows and OK reach each one.
 */
export function ThemeChoice() {
  const choice = useTheme(DISPLAY_THEME);
  return (
    <fieldset className="px-4 py-2">
      {/* Floated, so the legend is laid out like any line and starts at the left. */}
      <legend className="float-left mb-2 w-full text-left text-base font-medium text-muted">
        {t("theme.label")}
      </legend>
      <div className="clear-both grid grid-cols-3 gap-1 rounded-xl bg-chip/70 p-1">
        {THEME_CHOICES.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={choice === option}
            data-testid={`display-theme-${option}`}
            onClick={() => setTheme(DISPLAY_THEME, option)}
            className={`min-h-12 rounded-lg px-2 text-sm font-medium leading-tight transition-colors ${choice === option ? "bg-selected text-ink shadow-sm" : "text-ink-soft hover:bg-hover-strong"}`}
          >
            {t(`theme.${option}`)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
