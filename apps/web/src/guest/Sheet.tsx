import { type ReactNode, useId, useRef } from "react";
import { t } from "../lib/i18n";
import { useModal } from "../ui/useModal";

/** A panel from the bottom of the phone (centred on wider screens), closed with Escape. */
export function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModal(box, onClose);
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-scrim/40 motion-safe:animate-[ok-fade_150ms_ease-out] sm:items-center sm:p-4">
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-2xl bg-overlay shadow-xl outline-none motion-safe:animate-[ok-rise_180ms_cubic-bezier(0.2,0.8,0.2,1)] sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 id={titleId} className="min-w-0 text-lg font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full px-3 py-1 text-muted transition-colors hover:bg-hover-strong"
          >
            {t("guest.close")}
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
        <div className="border-t border-border p-4">{footer}</div>
      </div>
    </div>
  );
}

/** − n + for a quantity. */
export function Stepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const button =
    "h-10 w-10 rounded-full bg-fill text-xl font-semibold transition-colors hover:bg-chip disabled:text-faint disabled:hover:bg-fill";
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        aria-label={t("guest.less")}
        className={button}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <span className="w-6 text-center text-lg font-semibold" title={t("guest.quantity")}>
        {value}
      </span>
      <button
        type="button"
        aria-label={t("guest.more")}
        className={button}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}
