import { type Order, orderBill } from "@openkedai/core";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, View } from "react-native";
import { ReceiptSearch } from "../orders/ReceiptSearch";
import { listOpenOrders } from "../pos/orders";
import { recentReceipts } from "../pos/refunds";
import { usePos, useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Loading, Screen, Segmented, useBottomSpace, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export default function OrdersRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <OpenOrders />;
}

/**
 * Held and in-progress orders (tap one to bring it back to the register), and today's paid
 * ones (tap one for its receipt, to reprint or refund it), with a search by receipt number and
 * receipt codes scanned (ADR 0042).
 */
function OpenOrders() {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, ctx, setCurrentOrderId, setPendingTable, dataVersion } = useReadyPos();
  const router = useRouter();
  const bottomSpace = useBottomSpace();
  const [tab, setTab] = useState<"open" | "paid">("open");
  // Reloads when other devices open, change or close orders (hub mode).
  const { value: orders } = useAsync(
    () => (tab === "open" ? listOpenOrders(ctx) : recentReceipts(ctx)),
    [ctx, dataVersion, tab],
  );

  const recall = (order: Order) => {
    if (tab === "paid") {
      router.push(`/receipt/${order.id}`);
      return;
    }
    setPendingTable(null);
    setCurrentOrderId(order.id);
    router.back();
  };

  const list = !orders ? (
    <Loading />
  ) : (
    <FlatList
      data={orders}
      keyExtractor={(order) => order.id}
      contentContainerStyle={[styles.list, bottomSpace]}
      ListEmptyComponent={
        <Text style={shared.subtitle}>
          {tab === "open" ? t("orders.empty") : t("orders.paidEmpty")}
        </Text>
      }
      renderItem={({ item }) => (
        <Tap accessibilityRole="button" onPress={() => recall(item)} style={styles.card}>
          <View style={styles.cardMain}>
            <Text style={styles.cardTitle}>
              {t(`channel.${item.channel}`)}
              {item.tableNumber ? ` · ${t("register.table", { number: item.tableNumber })}` : ""}
            </Text>
            <Text style={shared.subtitle}>
              {item.closed
                ? t("orders.paid", {
                    time: item.closed.at.slice(11, 16),
                    number: item.closed.receiptNumber,
                  })
                : t("orders.opened", {
                    time: item.opened.at.slice(11, 16),
                    count: item.lines.filter((line) => !line.voided && !line.moved).length,
                  })}
            </Text>
          </View>
          <Text style={styles.amount}>{money(orderBill(item).total)}</Text>
        </Tap>
      )}
    />
  );

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={shared.title}>{t("orders.title")}</Text>
        <Button label={t("common.done")} variant="ghost" onPress={() => router.back()} />
      </View>
      <View style={styles.tabs}>
        <Segmented
          options={[
            { value: "open" as const, label: t("orders.openTab") },
            { value: "paid" as const, label: t("orders.paidTab") },
          ]}
          value={tab}
          onChange={setTab}
          testID="orders-tab"
        />
      </View>
      {tab === "paid" ? <ReceiptSearch>{list}</ReceiptSearch> : list}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.lg,
  },
  tabs: {
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    maxWidth: 720,
    width: "100%",
    alignSelf: "center",
  },
  list: {
    paddingHorizontal: space.lg,
    gap: space.md,
    maxWidth: 720,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    backgroundColor: c.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
  },
  cardMain: { flex: 1, gap: space.xs },
  cardTitle: { fontSize: font.large, fontWeight: "700", color: c.text },
  amount: {
    fontSize: font.large,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
}));
