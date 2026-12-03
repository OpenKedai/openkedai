import type { Order } from "@openkedai/core";
import type { Catalog, Product } from "@openkedai/db";
import { useState } from "react";
import type { PosContext } from "../pos/context";
import { addItem, type ItemChoice, openOrderWithItem } from "../pos/orders";
import type { Opening } from "../pos/retail-orders";
import { choosesAfterWeighing } from "../pos/weight";
import type { Weighed } from "./WeightSheet";

/**
 * Adding an item from the register's sheets: the item sheet (options, quantity, note; opened with
 * the quantity typed or set first) and the weight sheet (ADR 0039), which goes on to the item sheet
 * when options are to be chosen.
 */
export function useRegisterAdds({
  ctx,
  staffId,
  order,
  opening,
  catalog,
  retail,
  added,
  run,
}: {
  ctx: PosContext;
  staffId: string;
  order: Order | null;
  opening: Opening;
  catalog: Catalog;
  retail: boolean;
  added: (next: Order, opened: boolean) => void;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [picking, setPicking] = useState<Product | null>(null);
  const [pickQuantity, setPickQuantity] = useState(1);
  /** The weight of the item on the item sheet, when it is sold by weight (ADR 0039). */
  const [weighed, setWeighed] = useState<Weighed | null>(null);

  const closeItem = () => {
    setPicking(null);
    setWeighed(null);
    setPickQuantity(1);
  };

  const add = (choice: ItemChoice) =>
    run(async () => {
      if (order) added(await addItem(ctx, staffId, order.id, choice), false);
      else added(await openOrderWithItem(ctx, staffId, opening, choice), true);
      closeItem();
    });

  return {
    picking,
    pickQuantity,
    weighed,
    add,
    closeItem,
    /** The item sheet for `product`, its stepper starting at `quantity`. */
    choose: (product: Product, quantity = 1) => {
      setPickQuantity(quantity);
      setPicking(product);
    },
    /** A weight from the weight sheet: the item sheet next when options are to be chosen. */
    addWeighed: (product: Product, weight: Weighed) => {
      if (!choosesAfterWeighing(product, catalog.modifierGroups, retail)) {
        return void add({ product, modifiers: [], ...weight });
      }
      setWeighed(weight);
      setPicking(product);
    },
  };
}
