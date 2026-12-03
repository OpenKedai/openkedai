import type { Order, PosExtras } from "@openkedai/core";
import { useState } from "react";
import type { PosContext } from "../pos/context";
import { missingFields } from "../pos/order-fields";
import { getOrder } from "../pos/orders";
import { type Printing, sendToKitchen } from "../pos/printing";

/**
 * The register's kitchen tickets: new items sent to the kitchen (printing problems never stop
 * the sale), and the order's required fields asked first when a ticket is about to print. While
 * the fields sheet is open (`detailing`), what was asked for waits and runs once it is done.
 */
export function useKitchenFirst({
  ctx,
  printing,
  staffId,
  order,
  setOrder,
  extras,
  kitchenCount,
  fail,
}: {
  ctx: PosContext;
  printing: Printing;
  staffId: string;
  order: Order | null;
  setOrder: (order: Order) => void;
  extras: PosExtras;
  kitchenCount: number;
  fail: (caught: unknown) => void;
}) {
  const [detailing, setDetailing] = useState(false);
  /** What to do once required order fields are filled in (before a kitchen ticket prints). */
  const [afterFields, setAfterFields] = useState<(() => Promise<void>) | null>(null);

  /** Sends new kitchen items; printing problems never stop the sale. */
  const sendKitchen = async (orderId: string) => {
    try {
      await sendToKitchen(ctx, printing, staffId, orderId);
      setOrder(await getOrder(ctx, orderId));
    } catch (caught) {
      fail(caught);
    }
  };

  /** Asks for the order's required fields first when a kitchen ticket is about to print. */
  const kitchenFirst = async (next: () => Promise<void>) => {
    if (order && kitchenCount > 0 && missingFields(order, extras).length > 0) {
      setAfterFields(() => next);
      setDetailing(true);
      return;
    }
    await next();
  };

  const fieldsClosed = () => {
    setDetailing(false);
    setAfterFields(null);
  };

  const fieldsDone = async () => {
    setDetailing(false);
    const next = afterFields;
    setAfterFields(null);
    if (next) await next();
  };

  return { detailing, setDetailing, sendKitchen, kitchenFirst, fieldsClosed, fieldsDone };
}
