import type { GuestMenu, GuestRequestView, GuestState } from "@openkedai/sync";
import { useState } from "react";
import { t } from "../lib/i18n";
import { GuestError, guestApi } from "./api";
import { type CartLine, cartKey, cartLineAmount, cartTotal, setQuantity, toRequest } from "./cart";
import { Sheet, Stepper } from "./Sheet";

/** The order before it is sent: quantities can change, then it goes to staff to confirm. */
export function CartSheet({
  cart,
  menu,
  state,
  money,
  onChange,
  onClose,
  onSent,
}: {
  cart: CartLine[];
  menu: GuestMenu;
  state: GuestState;
  money: (amount: number) => string;
  onChange: (cart: CartLine[]) => void;
  onClose: () => void;
  onSent: (sent: GuestRequestView) => Promise<void>;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooMany = cart.length > menu.limits.lines;

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await onSent(await guestApi.send(toRequest(cart)));
    } catch (failure) {
      setError(
        failure instanceof GuestError && failure.message ? failure.message : t("guest.offline"),
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet
      title={t("guest.yourOrder")}
      onClose={onClose}
      footer={
        <>
          {error && (
            <p role="alert" className="mb-3 rounded-lg bg-danger-soft p-3 text-danger-ink">
              {error}
            </p>
          )}
          {tooMany && (
            <p className="mb-3 text-warn">
              {t("guest.tooManyLines", { count: menu.limits.lines })}
            </p>
          )}
          <div className="mb-3 flex justify-between text-lg font-semibold">
            <span>{t("guest.itemsTotal")}</span>
            <span className="tabular-nums">{money(cartTotal(cart))}</span>
          </div>
          <button
            type="button"
            disabled={sending || cart.length === 0 || tooMany || state !== "open"}
            onClick={() => void send()}
            className="w-full rounded-xl bg-primary py-3 text-lg font-semibold text-on-primary transition-colors hover:bg-primary-strong disabled:bg-control"
          >
            {sending ? t("guest.sending") : t("guest.send")}
          </button>
        </>
      }
    >
      {cart.length === 0 ? (
        <p className="py-6 text-center text-muted">{t("guest.empty")}</p>
      ) : (
        <ul className="divide-y divide-border-soft">
          {cart.map((line, index) => (
            <li key={cartKey(line)} className="py-3">
              <div className="flex justify-between gap-3">
                <span className="font-medium">{line.name}</span>
                <span className="shrink-0 tabular-nums">{money(cartLineAmount(line))}</span>
              </div>
              {line.modifiers.length > 0 && (
                <p className="text-sm text-muted">
                  {line.modifiers.map((modifier) => modifier.name).join(", ")}
                </p>
              )}
              {line.note && <p className="text-sm italic text-muted">{line.note}</p>}
              <div className="mt-2 flex items-center justify-between">
                <Stepper
                  value={line.quantity}
                  min={0}
                  max={menu.limits.quantity}
                  onChange={(quantity) => onChange(setQuantity(cart, index, quantity))}
                />
                <button
                  type="button"
                  className="rounded-md px-2 py-1 text-sm font-medium text-danger transition-colors hover:bg-danger-soft"
                  onClick={() => onChange(setQuantity(cart, index, 0))}
                >
                  {t("guest.remove")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
