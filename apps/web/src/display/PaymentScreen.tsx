import type { DisplayPayment } from "@openkedai/sync";
import { t } from "../lib/i18n";
import { QrCode } from "../ui/QrCode";
import { FIGURES } from "./Totals";
import { Label, useMoney } from "./words";

/** The QR's side: at least 280 px, larger on a bigger screen, never wider than the window. */
const QR_BOX = "size-[clamp(17.5rem,48vmin,30rem)] max-w-[calc(100vw-2rem)]";

/**
 * Paying: the amount due in large figures, then by method: cash tendered and change, the card
 * reader, or the QR to scan (the shop's static DuitNow QR with the amount to enter, or an
 * integrated payment's exact-amount QR drawn here from the till's string).
 */
export function PaymentScreen({
  payment,
  qrImage,
}: {
  payment: DisplayPayment;
  qrImage: string | null;
}) {
  const money = useMoney();
  const qr = payment.method === "qr" || payment.qr ? payment.qr : undefined;
  const showsQr = qr?.kind === "payment" || (qr?.kind === "static" && qrImage);
  return (
    <div
      className={`flex min-h-0 flex-1 items-center justify-center gap-[clamp(1.5rem,6vmin,5rem)] overflow-y-auto px-[clamp(1rem,4vmin,3rem)] pb-[clamp(1rem,4vmin,3rem)] ${
        showsQr ? "flex-col landscape:flex-row" : "flex-col"
      }`}
    >
      <div
        className={`flex flex-col gap-[clamp(0.75rem,2.5vmin,2rem)] ${showsQr ? "portrait:items-center portrait:text-center" : "items-center text-center"}`}
      >
        {payment.part && (
          <Label
            k="display.part"
            params={{ number: payment.part.number, count: payment.part.count }}
            className="w-fit rounded-full bg-chip px-4 py-1 text-[clamp(1rem,1.8vmin+0.4rem,1.5rem)] font-medium text-ink-soft"
          />
        )}
        <div>
          <Label
            k="display.due"
            className="text-[clamp(1.25rem,2.8vmin+0.5rem,2.5rem)] font-semibold text-muted"
          />
          <p
            data-testid="display-due"
            className={`mt-2 text-[clamp(3.25rem,13vmin,9rem)] ${FIGURES}`}
          >
            {money(payment.due)}
          </p>
        </div>
        {payment.method === "cash" && payment.tendered !== undefined && (
          <dl className="grid w-full max-w-md grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-3 border-t border-control pt-[clamp(0.75rem,2vmin,1.5rem)] text-left text-[clamp(1.25rem,3vmin+0.5rem,2.75rem)]">
            <dt>
              <Label k="display.tendered" />
            </dt>
            <dd className="text-right font-semibold tabular-nums">{money(payment.tendered)}</dd>
            {payment.change !== undefined && (
              <>
                <dt className="text-success-ink">
                  <Label k="display.change" />
                </dt>
                <dd
                  data-testid="display-change"
                  className="text-right font-bold tabular-nums text-success-ink"
                >
                  {money(payment.change)}
                </dd>
              </>
            )}
          </dl>
        )}
        {payment.method === "card" && (
          <Label
            k="display.payOnReader"
            className="max-w-xl text-[clamp(1.25rem,3vmin+0.5rem,2.5rem)] font-medium text-ink-soft"
          />
        )}
        {showsQr && (
          <div className="text-[clamp(1.15rem,2.6vmin+0.5rem,2.25rem)] font-medium text-ink-soft">
            <Label k="display.scanQr" />
            {qr?.kind === "static" && (
              <Label
                k="display.enterAmount"
                params={{ amount: money(payment.due) }}
                className="mt-3 font-semibold text-ink"
              />
            )}
          </div>
        )}
      </div>
      {showsQr && (
        <div
          data-testid="display-qr"
          className="shrink-0 rounded-3xl bg-paper p-[clamp(0.75rem,2vmin,1.5rem)] shadow-lg ring-1 ring-border"
        >
          {qr?.kind === "payment" ? (
            <QrCode value={qr.data} label={t("display.scanQr")} size={480} className={QR_BOX} />
          ) : (
            <img
              src={qrImage ?? ""}
              alt={t("display.scanQr")}
              className={`${QR_BOX} object-contain`}
            />
          )}
        </div>
      )}
    </div>
  );
}
