import { usePos } from "../state/pos-provider";
import { Segmented } from "./components";
import { THEME_CHOICES, type ThemeChoice } from "./theme";
import { useThemeChoice } from "./use-theme";

/**
 * Light, Dark or Same as the device (the default), for this device's screens: switched at once,
 * remembered on the device like the language. The back office's words, so both apps say the same.
 */
export function ThemePicker() {
  const { t, setTheme } = usePos();
  const choice = useThemeChoice();
  return (
    <Segmented<ThemeChoice>
      fit="labels"
      testID="theme"
      value={choice}
      onChange={(next) => void setTheme(next)}
      options={THEME_CHOICES.map((value) => ({ value, label: t(`theme.${value}`) }))}
    />
  );
}
