import type { GuestTable } from "@openkedai/sync";
import { t } from "../lib/i18n";
import { lineText } from "../lib/measure";

const tone = {
  waiting: "bg-warn-tint text-warn-deep",
  accepted: "bg-success-tint text-success-deep",
  rejected: "bg-danger-tint text-danger-deep",
  cancelled: "bg-sunken text-ink-soft",
  expired: "bg-danger-tint text-danger-deep",
} as const;

/** The party's requests as staff answer them, and its running bill when the shop shows it. */
export function Orders({
  table,
  money,
  onCancel,
}: {
  table: GuestTable;
  money: (amount: number) => string;
  onCancel: (id: string) => Promise<void>;
}) {
  if (table.requests.length === 0 && !table.bill?.lines.length) return null;
  return (
    <section className="space-y-3 px-4 pt-4" aria-label={t("guest.orders")}>
      {table.requests.length > 0 && (
        <>
          <h2 className="font-semibold">{t("guest.orders")}</h2>
          <ul className="space-y-2">
            {table.requests.map((request) => (
              <li
                key={request.id}
                data-testid="guest-request"
                className="rounded-lg border border-border p-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={`min-w-0 rounded-2xl px-3 py-1 text-sm leading-snug font-medium ${tone[request.status]}`}
                  >
                    {t(`guest.status.${request.status}`)}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">{money(request.total)}</span>
                </div>
                <p className="mt-2 text-sm text-ink-soft">
                  {request.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")}
                </p>
                {request.status === "waiting" && (
                  <button
                    type="button"
                    className="-mx-2 mt-1 rounded-md px-2 py-1 text-sm font-medium text-danger transition-colors hover:bg-danger-soft"
                    onClick={() => void onCancel(request.id)}
                  >
                    {t("guest.cancel")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {table.bill && table.bill.lines.length > 0 && (
        <div className="rounded-lg bg-subtle p-3" data-testid="guest-bill">
          <h2 className="font-semibold">{t("guest.bill")}</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {table.bill.lines.map((line, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a bill's lines never reorder.
              <li key={`${line.name}-${index}`} className="flex justify-between gap-3">
                <span>
                  {lineText(line)}
                  {line.modifiers.length > 0 && (
                    <span className="text-quiet"> ({line.modifiers.join(", ")})</span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums">{money(line.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between border-t border-border pt-2 font-semibold">
            <span>{t("guest.billTotal")}</span>
            <span className="tabular-nums">{money(table.bill.total)}</span>
          </p>
        </div>
      )}
    </section>
  );
}
