import type { Money, Order } from "@openkedai/core";
import { newId, type StaffMember } from "@openkedai/db";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PosContext } from "../pos/context";
import { HubDisplaySink } from "../pos/display";
import { type DisplayPaymentInput, displayStateFor, THANKS_MS } from "../pos/display-state";
import { defaultClient, type HubConnection } from "../pos/hub";
import { hubHas } from "../pos/hub-features";
import { cashRoundingIncrement, getOrder } from "../pos/orders";

/** How long changes gather before one state is worked out and published. */
const COALESCE_MS = 50;

/** One id per app start: the hub orders states within a session by `seq` (ADR 0041). */
const SESSION = newId();

const timers = {
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
  clearTimeout: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export type DisplayControls = {
  /** The checkout's payment view for the open order (method, cash typed, QR), or none. */
  setDisplayPayment: (payment: DisplayPaymentInput | null) => void;
  /** An order or a part was paid on this till: a thank-you for `THANKS_MS`. */
  showThanks: (paid: { paid: Money; change: Money }) => void;
};

/**
 * Publishes this till's order to its customer display through the hub (ADR 0041), when the hub
 * has the `customer-display` feature: on every change of the current order, the signed-in staff
 * member (locked shows idle), the data, the payment view and a thank-you, and after each event
 * this device stores (`kick`). Coalesced to one state per 50 ms; nothing in a sale waits for it
 * and its errors go nowhere: `HubDisplaySink` sends only once a display follows the till.
 */
export function useCustomerDisplay({
  ctx,
  hub,
  currentOrderId,
  staff,
  dataVersion,
}: {
  ctx: PosContext | null;
  hub: HubConnection | null;
  currentOrderId: string | null;
  staff: StaffMember | null;
  dataVersion: number;
}) {
  const sink = useRef<HubDisplaySink | null>(null);
  const [payment, setPayment] = useState<DisplayPaymentInput | null>(null);
  const [thanks, setThanks] = useState<{ paid: Money; change: Money; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const now = { ctx, currentOrderId, locked: staff === null, payment, thanks };
  const latest = useRef(now);
  latest.current = now;

  const enabled = ctx !== null && hub !== null && hubHas(hub, "customer-display");
  const url = hub?.url;
  const token = hub?.token;
  // A new sink only for a new hub.
  useEffect(() => {
    if (!enabled || !url || !token) return;
    const client = defaultClient(url, token);
    const made = new HubDisplaySink({
      send: (state) => client.displayState(state),
      timers,
      session: SESSION,
    });
    sink.current = made;
    made.wake();
    return () => {
      made.stop();
      if (sink.current === made) sink.current = null;
    };
  }, [enabled, url, token]);

  /** Works out the state from the latest inputs and publishes it, a few changes at a time. */
  const kick = useCallback(() => {
    if (!sink.current || timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const target = sink.current;
      const input = latest.current;
      if (!target || !input.ctx) return;
      const context = input.ctx;
      void (async () => {
        const order: Order | null = input.currentOrderId
          ? ((await getOrder(context, input.currentOrderId)) ?? null)
          : null;
        const state = displayStateFor(
          { order, payment: input.payment, thanks: input.thanks, locked: input.locked },
          { cashIncrement: await cashRoundingIncrement(context), now: Date.now() },
        );
        target.publish(state);
      })().catch(() => undefined);
    }, COALESCE_MS);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each of these changes what shows
  useEffect(kick, [kick, enabled, currentOrderId, staff, dataVersion, payment, thanks]);

  // A thank-you gives way to idle by itself.
  useEffect(() => {
    if (!thanks) return;
    const expire = setTimeout(() => setThanks(null), THANKS_MS);
    return () => clearTimeout(expire);
  }, [thanks]);

  const controls = useMemo<DisplayControls>(
    () => ({
      setDisplayPayment: setPayment,
      showThanks: ({ paid, change }) => {
        setPayment(null);
        setThanks({ paid, change, at: Date.now() });
      },
    }),
    [],
  );

  return {
    controls,
    kick,
    /** The engine heard the live connection open, or that a display came: send again. */
    wake: useCallback(() => sink.current?.wake(), []),
  };
}
