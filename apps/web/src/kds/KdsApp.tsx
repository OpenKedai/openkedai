import type { KitchenFeed } from "@openkedai/sync";
import { useEffect, useState } from "react";
import { chosenLocale, setLocale, t } from "../lib/i18n";
import { SourceLink } from "../ui/SourceLink";
import { Board } from "./Board";
import { Pair } from "./Pair";
import { screen, useScreen } from "./screen";

/** How long the "updating" note shows before the page loads again. */
const RELOAD_MS = 5000;

/** The kitchen display (ADR 0026): pair, pick a station, then the tickets. */
export function KdsApp() {
  const view = useScreen();
  const language = view.feed?.language;
  // Follow the shop's kitchen language until someone picks one on this screen.
  useEffect(() => {
    if (language && !chosenLocale()) setLocale(language, false);
  }, [language]);
  // The hub was updated past this page's version: load the hub's page again (ADR 0035).
  const outdated = view.status === "outdated";
  useEffect(() => {
    if (!outdated) return;
    const timer = setTimeout(() => window.location.reload(), RELOAD_MS);
    return () => clearTimeout(timer);
  }, [outdated]);

  // The tab names the station, for a browser with several screens open.
  const title = view.feed?.station
    ? `${view.feed.station.name} · ${t("kds.title")}`
    : t("kds.title");
  useEffect(() => {
    document.title = title;
  }, [title]);

  if (outdated) return <Splash>{t("kds.updating")}</Splash>;
  if (view.status === "unpaired" || view.status === "removed") {
    return <Pair removed={view.status === "removed"} />;
  }
  if (!view.feed) {
    return <Splash>{view.status === "offline" ? t("kds.offline") : t("kds.connecting")}</Splash>;
  }
  if (!view.feed.station) return <StationPicker feed={view.feed} />;
  return <Board view={view} feed={view.feed} station={view.feed.station} />;
}

export function Splash({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface p-6 text-center text-xl text-ink-soft">
      <div>{children}</div>
    </main>
  );
}

function StationPicker({ feed }: { feed: KitchenFeed }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <main className="min-h-screen bg-surface p-6 text-ink">
      <h1 className="text-sm font-medium uppercase tracking-wide text-quiet">{feed.shopName}</h1>
      <h2 className="mt-1 text-2xl font-semibold">{t("kds.station.choose")}</h2>
      {feed.stations.length === 0 ? (
        <p className="mt-6 max-w-xl text-lg text-muted">{t("kds.station.none")}</p>
      ) : (
        <div className="mt-6 grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
          {feed.stations.map((station) => (
            <button
              key={station.id}
              type="button"
              data-testid="kds-station"
              disabled={picked !== null}
              onClick={() => {
                setPicked(station.id);
                screen.selectStation(station.id);
              }}
              className="rounded-xl bg-raised px-5 py-6 text-left text-2xl font-semibold ring-1 ring-border transition-colors hover:bg-hover disabled:opacity-60"
            >
              {station.name}
              {station.categoryIds.length === 0 && (
                <span className="mt-1 block text-sm font-normal text-quiet">
                  {t("kds.station.everything")}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      <p className="mt-8">
        <SourceLink className="text-sm text-quiet hover:underline" />
      </p>
    </main>
  );
}
