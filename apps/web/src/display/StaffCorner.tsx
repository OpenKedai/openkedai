import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { useModal } from "../ui/useModal";
import { display } from "./display";
import { ThemeChoice } from "./ThemeChoice";

/** How long staff hold the corner: long enough that a customer leaning on it opens nothing. */
const HOLD_MS = 3000;

/**
 * The idle screen's top-left corner: held for 3 seconds (a finger, a mouse button, or a remote's
 * OK key), it opens the staff menu with Full screen, the theme and Unpair. Nothing on the display does
 * anything else when tapped, but the language button (ADR 0041).
 */
export function StaffCorner() {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const start = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), HOLD_MS);
  };
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <>
      <button
        type="button"
        data-testid="display-staff-corner"
        aria-label={t("display.staffMenu")}
        className="absolute top-0 left-0 size-20 touch-none select-none opacity-0 focus-visible:opacity-100"
        onPointerDown={start}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if ((event.key === "Enter" || event.key === " ") && !event.repeat) start();
        }}
        onKeyUp={cancel}
      />
      {open && <StaffMenu onClose={() => setOpen(false)} />}
    </>
  );
}

function StaffMenu({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onClose);
  const row =
    "min-h-14 w-full rounded-xl px-4 text-left text-xl font-medium transition-colors hover:bg-hover-strong";
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center p-4">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("office.close")}
        className="absolute inset-0 bg-scrim/40 motion-safe:animate-[ok-fade_150ms_ease-out]"
        onClick={onClose}
      />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={t("display.staffMenu")}
        tabIndex={-1}
        className="relative grid w-80 max-w-full gap-1 rounded-2xl bg-overlay p-3 text-ink shadow-2xl ring-1 ring-border outline-none motion-safe:animate-[ok-rise_180ms_ease-out]"
      >
        <button
          type="button"
          className={row}
          onClick={() => {
            onClose();
            void document.documentElement.requestFullscreen?.().catch(() => {});
          }}
        >
          {t("display.fullScreen")}
        </button>
        <ThemeChoice />
        <button
          type="button"
          className={`${row} text-danger`}
          onClick={() => {
            if (window.confirm(t("display.unpairConfirm"))) display.unpair();
          }}
        >
          {t("display.unpair")}
        </button>
        <button type="button" className={row} onClick={onClose}>
          {t("office.close")}
        </button>
      </div>
    </div>
  );
}
