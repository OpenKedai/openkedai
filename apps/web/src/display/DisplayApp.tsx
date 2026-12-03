import { createTranslator } from "@openkedai/i18n";
import { useEffect } from "react";
import { setLocale, t } from "../lib/i18n";
import { useDisplay } from "./display";
import { Frame } from "./Frame";
import { IdleScreen } from "./IdleScreen";
import { OrderScreen } from "./OrderScreen";
import { Pair } from "./Pair";
import { PaymentScreen } from "./PaymentScreen";
import { ThanksScreen } from "./ThanksScreen";
import { useWakeLock } from "./wake-lock";
import { pickLanguage, usePickedLanguage, WordsProvider } from "./words";

/** How long the "updating" note shows before the page loads again. */
const RELOAD_MS = 5000;

/** The customer display (ADR 0041): pair, then the till's order, payment and thanks. */
export function DisplayApp() {
  const view = useDisplay();
  const picked = usePickedLanguage();
  const feed = view.feed;
  const resting = view.screen === "idle" || view.screen === "pairing";

  // The customer's language lasts for their order only: back to the shop's at idle.
  useEffect(() => {
    if (resting) pickLanguage(null);
  }, [resting]);
  // The shop's receipt language, unless a customer picked one.
  const language = picked ?? feed?.language;
  useEffect(() => {
    if (language) setLocale(language, false);
  }, [language]);
  const second =
    !picked && feed?.secondLanguage && feed.secondLanguage !== feed.language
      ? feed.secondLanguage
      : null;

  // The hub was updated past this page's version: load the hub's page again (ADR 0035).
  const outdated = view.status === "outdated";
  useEffect(() => {
    if (!outdated) return;
    const timer = setTimeout(() => window.location.reload(), RELOAD_MS);
    return () => clearTimeout(timer);
  }, [outdated]);

  const title = feed ? `${feed.shopName} · ${t("display.title")}` : t("display.title");
  useEffect(() => {
    document.title = title;
  }, [title]);
  useWakeLock(view.status !== "unpaired" && view.status !== "removed");

  if (outdated) {
    return (
      <main className="flex h-dvh items-center justify-center bg-surface p-6 text-center text-2xl text-ink-soft">
        {t("display.updating")}
      </main>
    );
  }
  if (view.screen === "pairing") return <Pair removed={view.status === "removed"} />;
  const state = feed?.state;
  if (!feed || !state || view.screen === "idle") {
    return (
      <IdleScreen
        shopName={feed?.shopName ?? null}
        status={view.status}
        second={
          second ? { lang: second, welcome: createTranslator(second)("display.welcome") } : null
        }
      />
    );
  }
  let body: React.ReactNode = null;
  if (view.screen === "order" && state.order) body = <OrderScreen order={state.order} />;
  else if (view.screen === "payment" && state.payment) {
    body = <PaymentScreen payment={state.payment} qrImage={view.qrImage} />;
  } else if (view.screen === "thanks" && state.thanks) {
    body = <ThanksScreen thanks={state.thanks} />;
  }
  return (
    <WordsProvider feed={feed} second={second}>
      <Frame view={view} shopName={feed.shopName}>
        {body}
      </Frame>
    </WordsProvider>
  );
}
