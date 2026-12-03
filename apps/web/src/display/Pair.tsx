import { useState } from "react";
import { t } from "../lib/i18n";
import { SourceLink } from "../ui/SourceLink";
import { display } from "./display";

/** The code from a pairing link (`/display#code=XXXX-XXXX`), read once and taken off the address. */
function codeFromLink(): string {
  const match = /(?:^#|&)code=([^&]+)/.exec(window.location.hash);
  if (!match?.[1]) return "";
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return decodeURIComponent(match[1]).toUpperCase();
}

/**
 * Pairing with a display pairing code made on the till it will follow or in the back office
 * (ADR 0041): the till is chosen by staff there, never here.
 */
export function Pair({ removed }: { removed: boolean }) {
  const [code, setCode] = useState(codeFromLink);
  const [name, setName] = useState(() => t("display.defaultName"));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const field =
    "mt-1 w-full rounded-lg border border-control bg-raised px-3 py-3 text-xl text-ink outline-none transition-colors focus:border-focus focus:ring-2 focus:ring-focus/30";
  return (
    <main
      data-testid="display-screen"
      data-screen="pairing"
      className="flex min-h-dvh items-center justify-center bg-surface p-6 text-ink"
    >
      <form
        className="w-full max-w-md space-y-5"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setFailed(false);
          try {
            await display.pair(code.trim(), name.trim() || t("display.defaultName"));
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <p className="text-sm font-medium uppercase tracking-wide text-muted">
            {t("display.title")}
          </p>
          <h1 className="mt-1 text-3xl font-semibold">{t("display.pairTitle")}</h1>
        </div>
        {removed && (
          <p
            data-testid="display-removed"
            className="rounded-lg bg-danger-soft p-3 text-danger-ink"
          >
            {t("display.removed")}
          </p>
        )}
        <p className="text-ink-soft">{t("display.pairHint")}</p>
        <label className="block">
          <span className="text-sm text-ink-soft">{t("display.code")}</span>
          <input
            className={`${field} font-mono uppercase tracking-widest`}
            data-testid="display-code"
            required
            autoComplete="off"
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        <label className="block">
          <span className="text-sm text-ink-soft">{t("display.name")}</span>
          <input
            className={field}
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {failed && (
          <p role="alert" className="text-danger">
            {t("display.pairFailed")}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-inverse py-3 text-xl font-semibold text-on-inverse transition-colors hover:bg-inverse-hover disabled:opacity-60"
        >
          {t("display.pair")}
        </button>
        <p className="text-center">
          <SourceLink className="text-sm text-muted hover:underline" />
        </p>
      </form>
    </main>
  );
}
