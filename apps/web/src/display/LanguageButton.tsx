import { LOCALE_NAMES, LOCALES, type Locale } from "@openkedai/i18n";
import { useRef, useState } from "react";
import { setLocale, t, useLocale } from "../lib/i18n";
import { useModal } from "../ui/useModal";
import { pickLanguage } from "./words";

/**
 * The customer's language switch: English, Malay or Chinese for their own order. It lasts
 * until the display goes idle, then the shop's language is back (ADR 0041).
 */
export function LanguageButton() {
  const [open, setOpen] = useState(false);
  const locale = useLocale();
  return (
    <>
      <button
        type="button"
        data-testid="display-language"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex min-h-12 items-center gap-2 rounded-full bg-raised px-4 text-[clamp(0.95rem,1.2vmin+0.6rem,1.25rem)] font-medium text-ink-soft ring-1 ring-border transition-colors hover:bg-hover"
      >
        <GlobeIcon />
        <span lang={locale}>{LOCALE_NAMES[locale]}</span>
      </button>
      {open && (
        <Choices
          current={locale}
          onClose={() => setOpen(false)}
          onPick={(next) => {
            pickLanguage(next);
            setLocale(next, false);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function Choices({
  current,
  onClose,
  onPick,
}: {
  current: Locale;
  onClose: () => void;
  onPick: (locale: Locale) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onClose);
  return (
    <div className="fixed inset-0 z-20 flex items-start justify-end p-4">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("office.close")}
        className="absolute inset-0 bg-scrim/30 motion-safe:animate-[ok-fade_150ms_ease-out]"
        onClick={onClose}
      />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={t("display.language")}
        tabIndex={-1}
        className="relative mt-16 grid w-72 max-w-full gap-2 rounded-2xl bg-overlay p-3 shadow-2xl ring-1 ring-border outline-none motion-safe:animate-[ok-rise_180ms_ease-out]"
      >
        {LOCALES.map((option) => (
          <button
            key={option}
            type="button"
            lang={option}
            aria-pressed={option === current}
            onClick={() => onPick(option)}
            className={`min-h-14 rounded-xl px-4 text-left text-xl font-medium transition-colors ${
              option === current ? "bg-inverse text-on-inverse" : "text-label hover:bg-hover-strong"
            }`}
          >
            {LOCALE_NAMES[option]}
          </button>
        ))}
      </div>
    </div>
  );
}

function GlobeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-[1.2em]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9M12 3C9.5 5.7 8.2 8.7 8.2 12s1.3 6.3 3.8 9" />
    </svg>
  );
}
