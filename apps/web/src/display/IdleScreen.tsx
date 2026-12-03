import type { DisplayStatus } from "@openkedai/api-client";
import { t } from "../lib/i18n";
import { SourceLink } from "../ui/SourceLink";
import { OfflineNote } from "./Frame";
import { StaffCorner } from "./StaffCorner";

/**
 * Between customers: the shop's name and a welcome (in the receipt's languages), the source
 * link the licence asks for, and a small note while the hub can't be reached. Staff open the
 * display's menu by holding the top-left corner.
 */
export function IdleScreen({
  shopName,
  status,
  second,
}: {
  shopName: string | null;
  status: DisplayStatus;
  /** The welcome in the receipt's second language, when the shop has one. */
  second: { lang: string; welcome: string } | null;
}) {
  return (
    <main
      data-testid="display-screen"
      data-screen="idle"
      data-status={status}
      className="relative flex h-dvh flex-col items-center justify-center overflow-hidden bg-surface px-6 text-center text-ink"
    >
      <StaffCorner />
      <div className="flex max-w-5xl flex-col items-center gap-[clamp(0.75rem,3vmin,2rem)]">
        <p className="text-[clamp(1.5rem,6vmin,4rem)] font-semibold leading-tight text-primary">
          {t("display.welcome")}
          {second && (
            <span lang={second.lang} className="block text-[0.6em] font-medium text-muted">
              {second.welcome}
            </span>
          )}
        </p>
        {shopName ? (
          <h1
            data-testid="display-shop"
            className="text-[clamp(2.25rem,10vmin,7.5rem)] font-bold leading-[1.05] tracking-tight [overflow-wrap:anywhere]"
          >
            {shopName}
          </h1>
        ) : (
          <p className="text-[clamp(1.1rem,3vmin,1.75rem)] text-muted">{t("display.connecting")}</p>
        )}
      </div>
      <footer className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-4 p-[clamp(0.75rem,2.5vmin,1.5rem)]">
        {status === "offline" && <OfflineNote />}
        <SourceLink className="text-sm text-muted hover:underline" />
      </footer>
    </main>
  );
}
