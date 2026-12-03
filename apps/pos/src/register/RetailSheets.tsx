import type { Order } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import type { ItemChoice } from "../pos/orders";
import { addCustomLine, type Opening, openOrderWithCustomLine } from "../pos/retail-orders";
import { ProductForm } from "../settings/ProductForm";
import { useReadyPos } from "../state/pos-provider";
import { PriceSheet } from "./PriceSheet";
import type { useRetailRegister } from "./use-retail-register";
import { VariantSheet } from "./VariantSheet";
import { type Weighed, WeightSheet } from "./WeightSheet";

/**
 * The register's sheets for prices at the till (an open-price item, a custom amount), for
 * adding an item with a code no item had (ADR 0038), for an item's weight (ADR 0039), and the
 * choice of a parent's variants (ADR 0040).
 */
export function RetailSheets({
  search,
  order,
  opening,
  newItemCode,
  onNewItemDone,
  onAdd,
  onAdded,
  onWeighed,
  run,
}: {
  search: ReturnType<typeof useRetailRegister>;
  order: Order | null;
  opening: Opening;
  newItemCode: string | null;
  onNewItemDone: () => void;
  onAdd: (choice: ItemChoice) => Promise<void>;
  onAdded: (order: Order, opened: boolean) => void;
  onWeighed: (product: Product, weighed: Weighed) => void;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const { t, ctx, staff, reloadCatalog } = useReadyPos();
  return (
    <>
      <PriceSheet
        request={search.priceFor}
        onClose={() => search.askPrice(null)}
        onProduct={(product, price) => {
          const quantity = search.priceFor?.kind === "product" ? search.priceFor.quantity : 1;
          search.askPrice(null);
          void onAdd({ product, modifiers: [], quantity: quantity ?? 1, price });
        }}
        onCustom={(choice) => {
          search.askPrice(null);
          void run(async () => {
            const line = { ...choice, defaultName: t("print.customAmount") };
            if (order) onAdded(await addCustomLine(ctx, staff.id, order.id, line), false);
            else onAdded(await openOrderWithCustomLine(ctx, staff.id, opening, line), true);
          });
        }}
      />
      <VariantSheet
        parent={search.variantFor}
        onClose={() => search.chooseVariant(null)}
        onPick={(variant) => {
          search.chooseVariant(null);
          search.pick(variant);
        }}
      />
      <WeightSheet
        product={search.weighFor}
        onClose={() => search.askWeight(null)}
        onAdd={onWeighed}
      />
      {newItemCode ? (
        <ProductForm
          product={null}
          barcode={newItemCode}
          onCancel={onNewItemDone}
          onDone={async () => {
            onNewItemDone();
            search.clearNotice();
            await reloadCatalog();
          }}
        />
      ) : null}
    </>
  );
}
