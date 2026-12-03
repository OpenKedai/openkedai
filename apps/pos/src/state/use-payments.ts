import type { Tender } from "@openkedai/core";
import { type RefObject, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";
import type { PosContext } from "../pos/context";
import { defaultClient, type HubConnection } from "../pos/hub";
import { hubHas } from "../pos/hub-features";
import { hubDriver, type PaymentDriver, recoverPayments, shopTenders } from "../pos/payments";
import { type Printing, printPaidReceipt } from "../pos/printing";

/**
 * The owner's payment types and the driver for integrated payments (ADR 0027). Integrated
 * payments go through the hub, so there is no driver in single-device mode, or with a hub
 * that doesn't list them (ADR 0035). On start and
 * on coming back to the app, payments left waiting (the app was killed mid-payment) are
 * asked about and recorded if they were paid, and their receipts print as after any sale.
 */
export function usePayments(
  ctx: PosContext | null,
  hub: HubConnection | null,
  /** Changes when the menu reloads, which brings the payment types with it. */
  catalogVersion: unknown,
  onRecovered: () => void,
  printing: RefObject<Printing | null>,
): { ownTenders: Tender[]; payments: PaymentDriver | null } {
  const [ownTenders, setOwnTenders] = useState<Tender[]>([]);
  const payments = useMemo(
    () =>
      hub && hubHas(hub, "integrated-payments")
        ? hubDriver(defaultClient(hub.url, hub.token))
        : null,
    [hub],
  );

  useEffect(() => {
    if (!ctx || catalogVersion === undefined) return;
    void shopTenders(ctx).then(setOwnTenders);
  }, [ctx, catalogVersion]);

  useEffect(() => {
    if (!ctx || !payments) return;
    const recover = () =>
      void recoverPayments(ctx, payments)
        .then((views) => {
          const paid = views.flatMap((view) => (view.paid ? [view.paid] : []));
          if (paid.length > 0) onRecovered();
          // In the background, like the checkout: a missing printer never holds anything up.
          for (const result of paid) {
            if (printing.current)
              void printPaidReceipt(ctx, printing.current, result).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    recover();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") recover();
    });
    return () => subscription.remove();
  }, [ctx, payments, onRecovered, printing]);

  return { ownTenders, payments };
}
