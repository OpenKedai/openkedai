import type { DisplayView } from "@openkedai/api-client";
import { t } from "../lib/i18n";
import { LanguageButton } from "./LanguageButton";

/**
 * The frame around the order, payment and thank-you screens: the shop's name, a quiet note
 * while the hub can't be reached, and the customer's language button. The screen fills the
 * window exactly and never scrolls as a whole; only the order's lines scroll.
 */
export function Frame({
  view,
  shopName,
  children,
}: {
  view: DisplayView;
  shopName: string;
  children: React.ReactNode;
}) {
  return (
    <main
      data-testid="display-screen"
      data-screen={view.screen}
      data-status={view.status}
      className="flex h-dvh flex-col overflow-hidden bg-surface text-ink"
    >
      <header className="flex shrink-0 items-center gap-3 px-[clamp(1rem,3vmin,2.5rem)] py-[clamp(0.5rem,1.6vmin,1.25rem)]">
        <h1 className="min-w-0 flex-1 truncate text-[clamp(1.05rem,2.2vmin+0.45rem,2rem)] font-semibold tracking-tight">
          {shopName}
        </h1>
        {view.status === "offline" && <OfflineNote />}
        <LanguageButton />
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </main>
  );
}

/** A small note that the hub is away; the screen still shows what it had (ADR 0041). */
export function OfflineNote() {
  return (
    <span
      data-testid="display-offline"
      className="flex items-center gap-2 rounded-full bg-chip px-3 py-1 text-sm text-ink-soft"
    >
      <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
      {t("display.offline")}
    </span>
  );
}
