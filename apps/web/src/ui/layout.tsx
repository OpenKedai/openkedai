import { type ReactNode, useEffect, useId, useRef } from "react";
import { t } from "../lib/i18n";
import { useModal } from "./useModal";

/** The browser tab's title: the page's, then the app's ("Menu · OpenKedai"). */
export function usePageTitle(title: string | undefined): void {
  useEffect(() => {
    if (title) document.title = `${title} · OpenKedai`;
  }, [title]);
}

export function Page({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      {/* min-h-10: the title sits at the same height whether or not the page has buttons. */}
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-balance text-ink">{title}</h1>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Card({
  title,
  actions,
  children,
  className = "",
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl bg-raised p-4 shadow-sm ring-1 ring-border sm:p-5 ${className}`}
    >
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "success";
  children: ReactNode;
}) {
  const tones = {
    info: "bg-primary-soft text-primary-strong ring-primary-tint",
    error: "bg-danger-soft text-danger-ink ring-danger-line",
    success: "bg-success-soft text-success-ink ring-success-line",
  };
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-lg px-4 py-3 text-sm ring-1 ${tones[tone]}`}
    >
      {children}
    </div>
  );
}

export function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : String(error);
  return <Notice tone="error">{t("office.error", { message })}</Notice>;
}

export function Loading() {
  return <p className="px-4 py-8 text-center text-sm text-quiet">{t("office.loading")}</p>;
}

/** A table that scrolls sideways on phones instead of squashing. */
/** A column heading; `wide` columns only show from tablet width up, `numeric` ones align right. */
export type Heading = ReactNode | { label: ReactNode; wide?: boolean; numeric?: boolean };

export function Table({ head, children }: { head: Heading[]; children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[18rem] border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-quiet">
            {head.map((cell, index) => {
              const heading =
                cell !== null && typeof cell === "object" && "label" in cell
                  ? cell
                  : { label: cell };
              return (
                <th
                  // biome-ignore lint/suspicious/noArrayIndexKey: headers are fixed.
                  key={index}
                  className={`px-4 py-2 font-medium sm:px-3 ${heading.wide ? "hidden sm:table-cell" : ""} ${heading.numeric ? "text-right" : ""}`}
                >
                  {heading.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-soft [&>tr]:transition-colors [&>tr:hover]:bg-hover">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function Cell({
  children,
  numeric = false,
  wide = false,
  className = "",
}: {
  children?: ReactNode;
  numeric?: boolean;
  /** Only from tablet width up, like its heading. */
  wide?: boolean;
  className?: string;
}) {
  return (
    <td
      className={`px-4 py-2 align-middle sm:px-3 ${numeric ? "text-right tabular-nums" : ""} ${wide ? "hidden sm:table-cell" : ""} ${className}`}
    >
      {children}
    </td>
  );
}

/** A dialog over the page; Escape, the backdrop or the × closes it (keyboard: ui/useModal.ts). */
export function Dialog({
  title,
  onClose,
  children,
  closeButton = true,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** False where the dialog's own buttons already say Close. */
  closeButton?: boolean;
  /** Room for a table of lines (receiving, counting, an item's history). */
  wide?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModal(box, onClose);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-scrim/40 motion-safe:animate-[ok-fade_150ms_ease-out] sm:items-center sm:p-4">
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-overlay p-5 shadow-xl outline-none motion-safe:animate-[ok-rise_180ms_cubic-bezier(0.2,0.8,0.2,1)] sm:rounded-2xl sm:p-6 ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}
      >
        <h2
          id={titleId}
          className={`mb-4 text-lg font-semibold text-balance text-ink ${closeButton ? "pr-10" : ""}`}
        >
          {title}
        </h2>
        {children}
        {/* Last in the tab order, so focus starts on the form's first field. */}
        {closeButton && <CloseButton onClick={onClose} />}
      </div>
    </div>
  );
}

/** The × in a dialog's corner. */
function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("office.close")}
      title={t("office.close")}
      className="absolute top-3.5 right-3.5 inline-flex size-9 items-center justify-center rounded-lg text-quiet transition-colors hover:bg-hover-strong hover:text-ink sm:top-4.5 sm:right-4.5"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5" fill="none">
        <path
          d="M5 5l10 10M15 5L5 15"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

/** A sentence with an address in it, the address set in monospace so it reads exactly. */
export function WithCode({ text, code }: { text: string; code: string }) {
  const at = code ? text.indexOf(code) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <code className="rounded bg-sunken px-1 py-0.5 font-mono text-[0.92em] break-all text-ink">
        {code}
      </code>
      {text.slice(at + code.length)}
    </>
  );
}
