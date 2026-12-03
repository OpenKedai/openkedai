import { formatMoney, formatRate, sen } from "@openkedai/core";
import { matchLocale } from "@openkedai/i18n";
import type { GuestMenu, GuestTable } from "@openkedai/sync";
import { useCallback, useEffect, useState } from "react";
import { chosenLocale, currentLocale, setLocale, t } from "../lib/i18n";
import { SourceLink } from "../ui/SourceLink";
import { GuestError, guestApi, guestCode } from "./api";
import { CartSheet } from "./CartSheet";
import { addToCart, type CartLine, cartCount, cartTotal } from "./cart";
import { ItemSheet } from "./ItemSheet";
import { LanguageButton } from "./LanguageButton";
import { MenuList } from "./MenuList";
import { Orders } from "./Orders";

/** How often the page asks how its requests are doing. */
const POLL_MS = 10_000;

type Load =
  | { kind: "loading" }
  | { kind: "failed"; error: GuestError }
  | { kind: "ready"; menu: GuestMenu };

/**
 * The guests' page (ADR 0028): the menu of one table's shop in the guest's language, a cart,
 * and the party's requests as staff confirm them. Pay at the counter.
 */
export function GuestApp() {
  const [load, setLoad] = useState<Load>(() =>
    guestCode() ? { kind: "loading" } : { kind: "failed", error: new GuestError(404, "") },
  );
  const [table, setTable] = useState<GuestTable | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setTable(await guestApi.table());
    } catch {
      // The next poll tries again; the menu stays usable.
    }
  }, []);

  const loadMenu = useCallback(async () => {
    if (!guestCode()) return;
    setLoad({ kind: "loading" });
    try {
      const menu = await guestApi.menu();
      // The phone's language if it's one of ours, else the shop's.
      if (!chosenLocale() && !matchLocale(navigator.languages ?? []))
        setLocale(menu.language, false);
      setLoad({ kind: "ready", menu });
      void refresh();
    } catch (error) {
      setLoad({
        kind: "failed",
        error: error instanceof GuestError ? error : new GuestError(0, ""),
      });
    }
  }, [refresh]);

  useEffect(() => {
    void loadMenu();
    const onHash = () => void loadMenu();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [loadMenu]);

  useEffect(() => {
    if (load.kind !== "ready") return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load.kind, refresh]);

  // The tab says whose menu it is.
  const shopName = load.kind === "ready" ? load.menu.shopName : null;
  useEffect(() => {
    if (shopName) document.title = shopName;
  }, [shopName]);

  if (load.kind === "loading") return <Message>{t("guest.loading")}</Message>;
  if (load.kind === "failed") {
    const { error } = load;
    return (
      <Message>
        <p>{!guestCode() ? t("guest.noCode") : error.message || t("guest.offline")}</p>
        {guestCode() && error.status !== 404 && (
          <button type="button" onClick={() => void loadMenu()} className={`${pill} mt-4`}>
            {t("guest.retry")}
          </button>
        )}
      </Message>
    );
  }

  const { menu } = load;
  const money = (amount: number) => formatMoney(sen(amount), menu.currency);
  const state = table?.state ?? menu.state;
  const product = menu.products.find((candidate) => candidate.id === open);

  return (
    <div className="mx-auto min-h-screen max-w-2xl bg-raised pb-28 shadow-sm">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-raised/95 px-4 py-3 backdrop-blur">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold">{menu.shopName}</h1>
          <p className="text-sm text-muted">{t("guest.table", { name: menu.tableName })}</p>
        </div>
        <LanguageButton />
      </header>
      {state !== "open" && (
        <p role="status" className="m-4 rounded-lg bg-warn-tint p-3 text-warn-deep">
          {t(state === "paused" ? "guest.state.paused" : "guest.state.seatFirst")}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="m-4 rounded-lg bg-success-soft p-3 text-success-deep"
          data-testid="guest-notice"
        >
          {notice}
        </p>
      )}
      {table && (
        <Orders
          table={table}
          money={money}
          onCancel={async (id) => {
            await guestApi.cancel(id).catch(() => undefined);
            await refresh();
          }}
        />
      )}
      <MenuList menu={menu} money={money} onOpen={setOpen} />
      <p className="px-4 pt-6 text-sm text-quiet">
        {[
          menu.pricing === "exclusive" ? t("guest.prices.exclusive") : "",
          menu.serviceChargeBasisPoints > 0
            ? t("guest.prices.serviceCharge", { rate: formatRate(menu.serviceChargeBasisPoints) })
            : "",
          t("guest.payAtCounter"),
        ]
          .filter(Boolean)
          // Chinese sentences end in "。" and need no space between them.
          .join(currentLocale() === "zh-Hans" ? "" : " ")}
      </p>
      <p className="px-4 pt-4">
        <SourceLink className="text-xs text-faint hover:underline" />
      </p>
      {cart.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-2xl p-4">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between gap-3 rounded-xl bg-primary px-5 py-4 text-lg font-semibold text-on-primary shadow-lg transition-colors hover:bg-primary-strong motion-safe:animate-[ok-rise_180ms_cubic-bezier(0.2,0.8,0.2,1)]"
          >
            <span>{t("guest.viewOrder", { count: cartCount(cart) })}</span>
            <span className="tabular-nums">{money(cartTotal(cart))}</span>
          </button>
        </div>
      )}
      {product && (
        <ItemSheet
          menu={menu}
          product={product}
          money={money}
          onClose={() => setOpen(null)}
          onAdd={(line) => {
            setCart((current) => addToCart(current, line, menu.limits.quantity));
            setOpen(null);
          }}
        />
      )}
      {cartOpen && (
        <CartSheet
          cart={cart}
          menu={menu}
          state={state}
          money={money}
          onChange={setCart}
          onClose={() => setCartOpen(false)}
          onSent={async (sent) => {
            setCart([]);
            setCartOpen(false);
            // Accepted on its own (auto-accept): nobody still has to confirm it.
            setNotice(t(sent.status === "accepted" ? "guest.sentConfirmed" : "guest.sent"));
            await refresh();
          }}
        />
      )}
    </div>
  );
}

export const pill =
  "rounded-full bg-primary px-5 py-2 font-semibold text-on-primary disabled:bg-control";

function Message({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6 text-center text-lg text-ink-soft">
      <div className="max-w-sm">
        {children}
        <div className="mt-6 flex justify-center">
          <LanguageButton />
        </div>
        <p className="mt-6">
          <SourceLink className="text-xs text-faint hover:underline" />
        </p>
      </div>
    </main>
  );
}
