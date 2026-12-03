import type { Discount, Order, OrderField } from "@openkedai/core";
import type { StaffMember } from "@openkedai/db";
import { setOrderFields } from "../pos/order-fields";
import { setBillDiscount, voidItem } from "../pos/orders";
import { printVoidToKitchen } from "../pos/printing";
import { changeLine } from "../pos/sold-by";
import { useReadyPos } from "../state/pos-provider";
import { DiscountSheet } from "./DiscountSheet";
import { FieldsSheet } from "./FieldsSheet";
import { LineSheet } from "./LineSheet";
import { OrderActionsSheet } from "./OrderActionsSheet";

/** How long a sheet takes to fade away (its modal), before the modal under it may close. */
const SHEET_CLOSE_MS = 450;

/**
 * The sheets that open from the cart: a line, the order's details, the bill discount and the
 * order's actions. On phones the cart is itself a modal, and iOS can only present a modal from the
 * top one, so the register renders these inside it while it is open.
 */
export function CartSheets({
  order,
  setOrder,
  lineId,
  setLineId,
  seats,
  members,
  detailing,
  orderFields,
  onFieldsDone,
  onFieldsClose,
  discounting,
  setDiscounting,
  acting,
  setActing,
  cartOpen,
  setCartOpen,
  onOpenOrder,
  clear,
  clearError,
  run,
  fail,
}: {
  order: Order | null;
  setOrder: (order: Order | null) => void;
  lineId: string | null;
  setLineId: (lineId: string | null) => void;
  seats: number;
  members: readonly StaffMember[];
  detailing: boolean;
  orderFields: readonly OrderField[];
  /** The order's details were saved: carry on with what was waiting for them. */
  onFieldsDone: () => Promise<void>;
  onFieldsClose: () => void;
  discounting: boolean;
  setDiscounting: (on: boolean) => void;
  acting: boolean;
  setActing: (on: boolean) => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  /** An order picked from the order sheet (moved, merged…) that is still open. */
  onOpenOrder: (order: Order) => void;
  clear: (options?: { keepCart?: boolean }) => void;
  clearError: () => void;
  run: (action: () => Promise<void>) => Promise<void>;
  fail: (caught: unknown) => void;
}) {
  const { ctx, staff, printing, locale } = useReadyPos();
  const editingLine = order?.lines.find((line) => line.lineId === lineId) ?? null;
  return (
    <>
      <LineSheet
        line={editingLine}
        seats={seats}
        staff={staff}
        members={members}
        onClose={() => setLineId(null)}
        onChange={(id, change) =>
          run(async () => {
            if (order) setOrder(await changeLine(ctx, staff, order, id, change));
            setLineId(null);
          })
        }
        onVoid={(id, reason) =>
          run(async () => {
            if (order) {
              setOrder(await voidItem(ctx, staff.id, order.id, id, reason));
              await printVoidToKitchen(ctx, printing, order.id, id);
            }
            setLineId(null);
          })
        }
      />
      <FieldsSheet
        visible={detailing}
        order={order}
        fields={orderFields}
        onClose={onFieldsClose}
        onSave={async (values) => {
          if (order) setOrder(await setOrderFields(ctx, staff.id, order.id, values, locale));
          await onFieldsDone();
        }}
      />
      <DiscountSheet
        visible={discounting}
        current={order?.billDiscount}
        onClose={() => setDiscounting(false)}
        onApply={(discount: Discount | null) =>
          run(async () => {
            if (order) setOrder(await setBillDiscount(ctx, staff.id, order.id, discount));
            setDiscounting(false);
          })
        }
      />
      <OrderActionsSheet
        order={order}
        visible={acting}
        onClose={() => setActing(false)}
        onOrder={(next) => {
          clearError();
          if (next?.status === "open") {
            onOpenOrder(next);
          } else if (cartOpen) {
            // Cancelled from the order sheet over the phone's cart: the sheet's modal closes first,
            // then the cart's. Both at once left iOS showing a black screen.
            clear({ keepCart: true });
            setTimeout(() => setCartOpen(false), SHEET_CLOSE_MS);
          } else clear();
        }}
        onError={fail}
      />
    </>
  );
}
