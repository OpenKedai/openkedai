import { isLocale, LOCALE_NAMES, LOCALES } from "@openkedai/i18n";
import { useRef, useState } from "react";
import { setLocale, t, useLocale } from "../lib/i18n";
import { isThemeChoice, KITCHEN_THEME, setTheme, THEME_CHOICES, useTheme } from "../lib/theme";
import { useModal } from "../ui/useModal";
import { screen } from "./screen";

const SOUND_KEY = "openkedai.kds.sound";
const TEXT_SIZE_KEY = "openkedai.kds.textSize";

/** Text sizes for the screen, as a share of the browser's: larger for a TV across the room. */
const TEXT_SIZES = { normal: 100, large: 125, extraLarge: 150 } as const;
type TextSize = keyof typeof TEXT_SIZES;
const isTextSize = (value: string | null): value is TextSize =>
  value !== null && Object.hasOwn(TEXT_SIZES, value);

/** This screen's text size: normal unless changed on this screen. */
export function textSize(): TextSize {
  try {
    const saved = localStorage.getItem(TEXT_SIZE_KEY);
    return isTextSize(saved) ? saved : "normal";
  } catch {
    return "normal";
  }
}

/** Scales the whole page (the layout is in rem), cards and their columns included. */
export function applyTextSize(size: TextSize): void {
  document.documentElement.style.fontSize = `${TEXT_SIZES[size]}%`;
}

/** Whether to beep for new tickets: on unless turned off on this screen. */
export function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

/** The screen's own settings: language, theme, text size, sound, full screen, unpairing. */
export function ScreenMenu({ onClose }: { onClose: () => void }) {
  const locale = useLocale();
  const [sound, setSound] = useState(soundOn);
  const [size, setSize] = useState(textSize);
  const theme = useTheme(KITCHEN_THEME);
  const row =
    "flex w-full items-center justify-between gap-4 rounded-md py-3 text-left text-lg transition-colors hover:text-primary";
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onClose);
  return (
    <div className="fixed inset-0 z-10 flex justify-end">
      <button
        type="button"
        aria-label={t("kds.close")}
        tabIndex={-1}
        className="absolute inset-0 bg-scrim/60 motion-safe:animate-[ok-fade_150ms_ease-out]"
        onClick={onClose}
      />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={t("kds.menu")}
        tabIndex={-1}
        className="relative h-full w-full max-w-sm divide-y divide-border overflow-y-auto bg-overlay p-4 text-ink shadow-2xl outline-none motion-safe:animate-[ok-slide_200ms_cubic-bezier(0.2,0.8,0.2,1)]"
      >
        <label className={row}>
          <span>{t("office.language")}</span>
          <select
            className="rounded-md bg-chip px-2 py-1 text-ink"
            value={locale}
            onChange={(e) => isLocale(e.target.value) && setLocale(e.target.value)}
          >
            {LOCALES.map((option) => (
              <option key={option} value={option} lang={option}>
                {LOCALE_NAMES[option]}
              </option>
            ))}
          </select>
        </label>
        <label className={row}>
          <span>{t("theme.label")}</span>
          <select
            className="rounded-md bg-chip px-2 py-1 text-ink"
            value={theme}
            onChange={(e) =>
              isThemeChoice(e.target.value) && setTheme(KITCHEN_THEME, e.target.value)
            }
          >
            {THEME_CHOICES.map((option) => (
              <option key={option} value={option}>
                {t(`theme.${option}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={row}>
          <span>{t("kds.textSize")}</span>
          <select
            className="rounded-md bg-chip px-2 py-1 text-ink"
            value={size}
            onChange={(e) => {
              if (!isTextSize(e.target.value)) return;
              setSize(e.target.value);
              applyTextSize(e.target.value);
              try {
                localStorage.setItem(TEXT_SIZE_KEY, e.target.value);
              } catch {
                // Kept for this visit only.
              }
            }}
          >
            {(Object.keys(TEXT_SIZES) as TextSize[]).map((option) => (
              <option key={option} value={option}>
                {t(`kds.textSize.${option}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={row}>
          <span>{t("kds.sound")}</span>
          <input
            type="checkbox"
            className="size-5 accent-success-solid"
            checked={sound}
            onChange={(e) => {
              setSound(e.target.checked);
              try {
                localStorage.setItem(SOUND_KEY, e.target.checked ? "on" : "off");
              } catch {
                // Kept for this visit only.
              }
            }}
          />
        </label>
        <button
          type="button"
          className={row}
          onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
        >
          {t("kds.fullScreen")}
        </button>
        <button
          type="button"
          className={row}
          onClick={() => {
            onClose();
            screen.selectStation(null);
          }}
        >
          {t("kds.station.change")}
        </button>
        <button
          type="button"
          className={`${row} text-danger`}
          onClick={() => {
            if (window.confirm(t("kds.unpairConfirm"))) screen.unpair();
          }}
        >
          {t("kds.unpair")}
        </button>
        <button type="button" className={row} onClick={onClose}>
          {t("kds.close")}
        </button>
      </div>
    </div>
  );
}
