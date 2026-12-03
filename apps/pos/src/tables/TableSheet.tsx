import { orderBill } from "@openkedai/core";
import { useState } from "react";
import { View } from "react-native";
import { freeTable, type TableState } from "../pos/tables";
import { useReadyPos } from "../state/pos-provider";
import { Button, Sheet, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

type Props = {
  state: TableState | null;
  onClose: () => void;
  onOrder: (orderId: string) => void;
  onNewOrder: (state: TableState) => void;
  onFreed: () => void;
};

/** A busy or paid table: pick one of its orders, start another, or mark it free. */
export function TableSheet({ state, onClose, onOrder, onNewOrder, onFreed }: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, ctx, staff } = useReadyPos();
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{t("register.table", { number: state.table.name })}</Text>
      {state.orders.map((order) => (
        <Tap
          key={order.id}
          accessibilityRole="button"
          onPress={() => onOrder(order.id)}
          style={styles.order}
        >
          <Text style={styles.orderLabel}>
            {t("orders.opened", {
              time: order.opened.at.slice(11, 16),
              count: order.lines.filter((line) => !line.voided && !line.moved).length,
            })}
          </Text>
          <Text style={styles.amount}>{money(orderBill(order).total)}</Text>
        </Tap>
      ))}
      {state.status === "paid" ? <Text style={shared.subtitle}>{t("tables.paidHint")}</Text> : null}
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        {state.status === "paid" ? (
          <Button
            label={t("tables.markFree")}
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              try {
                await freeTable(ctx, staff.id, state);
                onFreed();
              } finally {
                setBusy(false);
              }
            }}
            style={styles.action}
            testID="mark-free"
          />
        ) : null}
        <Button
          label={t("tables.newOrder")}
          variant={state.status === "paid" ? "secondary" : "primary"}
          onPress={() => onNewOrder(state)}
          style={styles.action}
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  order: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  orderLabel: { fontSize: font.body, color: c.text },
  amount: {
    fontSize: font.body,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  actions: { flexDirection: "row", gap: space.md, flexWrap: "wrap" },
  action: { flex: 1, minWidth: 120 },
}));
