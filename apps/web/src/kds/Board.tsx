import type { KitchenView } from "@openkedai/api-client";
import type { KitchenFeed, KitchenStationInfo } from "@openkedai/sync";
import { useEffect, useRef, useState } from "react";
import { intlTag, t } from "../lib/i18n";
import { ScreenMenu, soundOn } from "./ScreenMenu";
import { beep, screen, useNow } from "./screen";
import { TicketCard } from "./TicketCard";

/** A station's tickets, oldest first, with the done list to recall from. */
export function Board({
  view,
  feed,
  station,
}: {
  view: KitchenView;
  feed: KitchenFeed;
  station: KitchenStationInfo;
}) {
  const [tab, setTab] = useState<"cook" | "done">("cook");
  const [menu, setMenu] = useState(false);
  const now = useNow();
  // The hub's clock: a tablet's own clock is often wrong.
  const offset = view.updatedAt === null ? 0 : Date.parse(feed.now) - view.updatedAt;
  const hubNow = now + offset;
  useNewTicketSound(feed);

  const clock = new Date(hubNow).toLocaleTimeString(intlTag(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  const offline = view.status === "offline";
  const tabClass = (active: boolean) =>
    `rounded-lg px-4 py-2 text-lg font-semibold transition-colors ${active ? "bg-inverse text-on-inverse" : "text-muted hover:bg-hover"}`;

  return (
    <main className="flex min-h-screen flex-col bg-surface text-ink">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <button
          type="button"
          className="mr-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-hover"
          onClick={() => screen.selectStation(null)}
          title={t("kds.station.change")}
        >
          <span className="block text-xs uppercase tracking-wide text-quiet">{feed.shopName}</span>
          <span className="block text-xl font-bold" data-testid="kds-station-name">
            {station.name}
          </span>
        </button>
        <nav className="flex gap-1">
          <button
            type="button"
            className={tabClass(tab === "cook")}
            aria-pressed={tab === "cook"}
            onClick={() => setTab("cook")}
            data-testid="kds-tab-cook"
          >
            {t("kds.toCook", { count: feed.tickets.length })}
          </button>
          <button
            type="button"
            className={tabClass(tab === "done")}
            aria-pressed={tab === "done"}
            onClick={() => setTab("done")}
            data-testid="kds-tab-done"
          >
            {t("kds.doneTab")}
          </button>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {view.unsent > 0 && (
            <span className="text-sm text-warn">{t("kds.unsent", { count: view.unsent })}</span>
          )}
          <span
            data-testid="kds-status"
            data-status={view.status}
            className={`rounded-full px-3 py-1 text-sm font-semibold ${offline ? "bg-danger-solid text-on-danger" : "bg-success-solid-strong text-on-success"}`}
          >
            {offline ? t("kds.offline") : t("kds.live")}
          </span>
          <span className="text-2xl font-semibold tabular-nums">{clock}</span>
          <button
            type="button"
            className="rounded-lg px-3 py-2 text-muted transition-colors hover:bg-hover hover:text-ink"
            onClick={() => setMenu(true)}
          >
            {t("kds.menu")}
          </button>
        </div>
      </header>
      {offline && (
        <p className="bg-danger-soft px-4 py-2 text-danger-ink" data-testid="kds-offline">
          {t("kds.offlineSince", {
            time:
              view.updatedAt === null
                ? "—"
                : new Date(view.updatedAt).toLocaleTimeString(intlTag(), {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
          })}
        </p>
      )}
      <section className="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3 p-3">
        {(tab === "cook" ? feed.tickets : feed.done).map((ticket) => (
          <TicketCard
            key={ticket.id}
            ticket={ticket}
            station={station}
            hubNow={hubNow}
            done={tab === "done"}
          />
        ))}
        {(tab === "cook" ? feed.tickets : feed.done).length === 0 && (
          <p className="col-span-full py-16 text-center text-xl text-quiet">
            {tab === "cook" ? t("kds.empty") : t("kds.doneEmpty")}
          </p>
        )}
      </section>
      {menu && <ScreenMenu onClose={() => setMenu(false)} />}
    </main>
  );
}

/** Beeps when a ticket arrives that wasn't there before (not on the first load). */
function useNewTicketSound(feed: KitchenFeed) {
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(feed.tickets.map((ticket) => ticket.id));
    const known = seen.current;
    seen.current = new Set([...(known ?? []), ...ids]);
    if (known && [...ids].some((id) => !known.has(id)) && soundOn()) beep();
  }, [feed]);
}
