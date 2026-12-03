import { useState } from "react";
import { t } from "../lib/i18n";
import { SourceLink } from "../ui/SourceLink";
import { screen } from "./screen";

/** Pairing with a code, like any device (ADR 0019). */
export function Pair({ removed }: { removed: boolean }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState(() => t("kds.pair.defaultName"));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const field =
    "mt-1 w-full rounded-lg border border-control bg-raised px-3 py-3 text-xl text-ink outline-none transition-colors focus:border-focus focus:ring-2 focus:ring-focus/40";
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface p-6 text-ink">
      <form
        className="w-full max-w-md space-y-5"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setFailed(false);
          try {
            await screen.pair(code.trim(), name.trim() || t("kds.pair.defaultName"));
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <p className="text-sm font-medium uppercase tracking-wide text-quiet">{t("kds.title")}</p>
          <h1 className="mt-1 text-3xl font-semibold">{t("kds.pair.title")}</h1>
        </div>
        {removed && (
          <p className="rounded-lg bg-danger-soft p-3 text-danger-ink">{t("kds.removed")}</p>
        )}
        <p className="text-muted">{t("kds.pair.intro")}</p>
        <label className="block">
          <span className="text-sm text-muted">{t("kds.pair.code")}</span>
          <input
            className={`${field} font-mono uppercase tracking-widest`}
            data-testid="kds-code"
            required
            autoComplete="off"
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        <label className="block">
          <span className="text-sm text-muted">{t("kds.pair.name")}</span>
          <input
            className={field}
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {failed && <p className="text-danger">{t("kds.pair.failed")}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-primary py-3 text-xl font-semibold text-on-primary transition-colors hover:bg-primary-strong disabled:opacity-60"
        >
          {t("kds.pair.submit")}
        </button>
        <p className="text-center">
          <SourceLink className="text-sm text-quiet hover:underline" />
        </p>
      </form>
    </main>
  );
}
