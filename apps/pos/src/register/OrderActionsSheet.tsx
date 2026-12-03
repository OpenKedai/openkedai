import { billableLines, type Order } from "@openkedai/core";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import {
  cancelOrder,
  mergeOrders,
  moveItems,
  moveItemsToNewOrder,
  moveToTable,
} from "../pos/moves";
import { getOrder, listOpenOrders } from "../pos/orders";
import { printBill, printMovedToKitchen } from "../pos/printing";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { MoveSheet } from "./MoveSheet";
import { TablePickerSheet } from "./TablePickerSheet";

type Mode = "menu" | "move" | "table" | "merge";

type Props = {
  order: Order | null;
  visible: boolean;
  onClose: () => void;
  /** The order the register shows after an action: the same one changed, or another. */
  onOrder: (order: Order | null) => void;
  onError: (error: unknown) => void;
};

/** What else can happen to an order: split, bill, move items or tables, merge, cancel. */
export function OrderActionsSheet({ order, visible, onClose, onOrder, onError }: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, staff, printing, floor, setCurrentOrderId } = useReadyPos();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("menu");
  const [notice, setNotice] = useState<string | null>(null);
  const { value: others } = useAsync(
    async () =>
      visible && order && mode === "merge"
        ? (await listOpenOrders(ctx)).filter((other) => other.id !== order.id)
        : [],
    [ctx, visible, order?.id, mode],
  );
  if (!visible || !order) return null;

  const close = () => {
    setMode("menu");
    setNotice(null);
    onClose();
  };
  const act = async (action: () => Promise<void>) => {
    try {
      await action();
      close();
    } catch (caught) {
      onError(caught);
      close();
    }
  };
  const paid = order.payments.length > 0;
  const empty = billableLines(order).length === 0;
  const hasTables = (floor?.tables.length ?? 0) > 0;

  if (mode === "move") {
    return (
      <MoveSheet
        order={order}
        onClose={close}
        onMove={(lines, target) =>
          act(async () => {
            const moved =
              target.kind === "new"
                ? await moveItemsToNewOrder(ctx, staff.id, order.id, lines)
                : await moveItems(ctx, staff.id, order.id, target.orderId, lines);
            await printMovedToKitchen(ctx, printing, moved.from, moved.to);
            onOrder(moved.from);
          })
        }
      />
    );
  }
  if (mode === "table") {
    return (
      <TablePickerSheet
        visible
        orderId={order.id}
        onClose={close}
        onPick={(state) =>
          act(async () => {
            const [busy] = state.orders;
            if (busy) {
              const merged = await mergeOrders(ctx, staff.id, busy.id, order.id);
              await printMovedToKitchen(ctx, printing, order, merged);
              setCurrentOrderId(merged.id);
              onOrder(merged);
              return;
            }
            const table = { tableId: state.table.id, tableNumber: state.table.name };
            const moved = await moveToTable(ctx, staff.id, order.id, table);
            await printMovedToKitchen(ctx, printing, order, moved);
            onOrder(moved);
          })
        }
      />
    );
  }

  return (
    <Sheet visible onClose={close}>
      <Text style={shared.title}>
        {mode === "merge" ? t("actions.mergeTitle") : t("actions.title")}
      </Text>
      {notice ? <Text style={shared.subtitle}>{notice}</Text> : null}
      {mode === "merge" ? (
        <SheetScrollView contentContainerStyle={styles.list}>
          {(others ?? []).length === 0 ? (
            <Text style={shared.subtitle}>{t("orders.empty")}</Text>
          ) : null}
          {(others ?? []).map((other) => (
            <Tap
              key={other.id}
              accessibilityRole="button"
              style={styles.item}
              disabled={other.payments.length > 0}
              onPress={() =>
                act(async () => {
                  const merged = await mergeOrders(ctx, staff.id, order.id, other.id);
                  await printMovedToKitchen(ctx, printing, other, merged);
                  onOrder(merged);
                })
              }
            >
              <Text style={styles.itemLabel}>
                {other.tableNumber
                  ? t("register.table", { number: other.tableNumber })
                  : t(`channel.${other.channel}`)}{" "}
                · {other.opened.at.slice(11, 16)}
              </Text>
              <Text style={styles.itemLabel}>
                {t("actions.items", { count: billableLines(other).length })}
              </Text>
            </Tap>
          ))}
        </SheetScrollView>
      ) : (
        <View style={styles.list}>
          <Button
            label={t("actions.split")}
            variant="secondary"
            disabled={paid || empty}
            onPress={() => {
              close();
              router.push(`/split/${order.id}`);
            }}
            testID="action-split"
          />
          <Button
            label={t("actions.printBill")}
            variant="secondary"
            disabled={empty}
            onPress={async () => {
              try {
                const jobs = await printBill(ctx, printing, staff.id, order.id);
                onOrder(await getOrder(ctx, order.id));
                setNotice(jobs > 0 ? t("actions.billPrinted") : t("receipt.noPrinter"));
              } catch (caught) {
                onError(caught);
              }
            }}
            testID="action-bill"
          />
          <Button
            label={t("actions.move")}
            variant="secondary"
            disabled={paid || empty}
            onPress={() => setMode("move")}
            testID="action-move"
          />
          {hasTables ? (
            <Button
              label={t("actions.moveTable")}
              variant="secondary"
              disabled={paid}
              onPress={() => setMode("table")}
              testID="action-table"
            />
          ) : null}
          <Button
            label={t("actions.merge")}
            variant="secondary"
            disabled={order.split !== undefined && paid}
            onPress={() => setMode("merge")}
            testID="action-merge"
          />
          {empty && !paid ? (
            <Button
              label={t("actions.cancelOrder")}
              variant="danger"
              onPress={() =>
                act(async () => {
                  await cancelOrder(ctx, staff.id, order.id, "empty");
                  onOrder(null);
                })
              }
              testID="action-cancel"
            />
          ) : null}
          {order.split ? (
            <Text style={shared.subtitle}>
              {t("actions.isSplit", { count: order.split.parts.length })}
            </Text>
          ) : null}
        </View>
      )}
      <Button label={t("common.close")} variant="ghost" onPress={close} />
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  list: { gap: space.sm },
  item: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  itemLabel: { fontSize: font.body, color: c.text },
}));
