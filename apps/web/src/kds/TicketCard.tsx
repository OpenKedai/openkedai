import type { KitchenStationInfo, KitchenTicket } from "@openkedai/sync";
import { useState } from "react";
import { intlTag, t } from "../lib/i18n";
import { lineText } from "../lib/measure";
import { screen } from "./screen";

const place = ({ channel, tableNumber }: { channel: string; tableNumber?: string }) =>
  tableNumber ? t("receipt.table", { number: tableNumber }) : t(`channel.${channel}` as never);

/** `12:05` for twelve minutes and five seconds. */
function age(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** One ticket: where it goes, how long it has waited (amber, then red), and what to cook. */
export function TicketCard({
  ticket,
  station,
  hubNow,
  done,
}: {
  ticket: KitchenTicket;
  station: KitchenStationInfo;
  hubNow: number;
  done: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const waited = hubNow - Date.parse(ticket.sentAt);
  const minutes = waited / 60_000;
  const tone = done
    ? "bg-deep text-on-deep"
    : minutes >= station.lateMinutes
      ? "bg-danger-solid text-on-danger"
      : minutes >= station.warnMinutes
        ? "bg-warn-solid text-on-warn"
        : "bg-chip text-ink";
  const act = async () => {
    setBusy(true);
    try {
      await (done ? screen.recall(ticket) : screen.bump(ticket));
    } finally {
      setBusy(false);
    }
  };
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(intlTag(), { hour: "2-digit", minute: "2-digit" });

  return (
    <article
      data-testid="kds-ticket"
      data-tone={tone.split(" ")[0]}
      className="flex flex-col overflow-hidden rounded-xl bg-raised text-ink shadow ring-1 ring-border"
    >
      <header className={`px-3 py-2 ${tone}`}>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-2xl font-bold">{place(ticket)}</h2>
          <span className="text-2xl font-bold tabular-nums">
            {done ? time(ticket.bumped?.at ?? ticket.cleared?.at ?? ticket.sentAt) : age(waited)}
          </span>
        </div>
        <div className="flex justify-between gap-2 text-sm opacity-80">
          <span>{t("kds.order", { reference: ticket.reference })}</span>
          <span>{time(ticket.sentAt)}</span>
        </div>
        {ticket.sentByName && (
          <div className="text-sm opacity-80">{t("kds.sentBy", { name: ticket.sentByName })}</div>
        )}
      </header>
      {ticket.movedFromPlace && (
        <p className="bg-info-tint px-3 py-1 text-sm font-semibold text-info-deep">
          {t("kds.movedFrom", { place: place(ticket.movedFromPlace) })}
        </p>
      )}
      {ticket.fields.length > 0 && (
        <ul className="border-b border-border px-3 py-1 text-sm font-semibold">
          {ticket.fields.map((field) => (
            <li key={field.label}>
              {field.label}: {field.value}
            </li>
          ))}
        </ul>
      )}
      <ul className="flex-1 divide-y divide-border px-3">
        {ticket.lines.map((line) => {
          const gone = line.state !== "cook";
          return (
            <li key={line.lineId} className="py-2">
              <div className={`text-lg font-semibold ${gone ? "text-danger line-through" : ""}`}>
                {line.state === "voided" && (
                  <span className="mr-1 no-underline">{t("kds.voided")}</span>
                )}
                {line.state === "moved" && (
                  <span className="mr-1 no-underline">{t("kds.movedAway")}</span>
                )}
                {lineText(line)}
              </div>
              {line.seat !== undefined && (
                <div className="text-sm text-quiet">{t("kds.seat", { seat: line.seat })}</div>
              )}
              {line.modifiers.map((modifier) => (
                <div key={modifier} className="pl-4 text-ink-soft">
                  – {modifier}
                </div>
              ))}
              {line.note && (
                <div className="pl-4 font-semibold text-primary-strong">* {line.note}</div>
              )}
            </li>
          );
        })}
      </ul>
      {ticket.cleared ? (
        // Done without a bump: there is nothing to bring back to cook.
        <p className="m-2 rounded-lg bg-chip py-3 text-center text-xl font-bold text-ink-soft">
          {t(`kds.cleared.${ticket.cleared.reason}`)}
        </p>
      ) : (
        <button
          type="button"
          data-testid={done ? "kds-recall" : "kds-bump"}
          disabled={busy}
          onClick={act}
          className={`m-2 rounded-lg py-3 text-xl font-bold transition-colors disabled:opacity-60 ${done ? "bg-chip text-ink hover:bg-hover-strong" : "bg-success-solid text-on-success hover:bg-success-solid-strong active:bg-success-solid-strong"}`}
        >
          {done ? t("kds.recall") : t("kds.bump")}
        </button>
      )}
    </article>
  );
}
