import {
  billableLines,
  cashDue,
  formatQuantity,
  type Order,
  type PaymentMethod,
  refundableQuantities,
  refundLines,
  refundTotal,
} from "@openkedai/core";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { cashRoundingIncrement, getOrder } from "../../pos/orders";
import { refundOrder } from "../../pos/refunds";
import { ShiftRequiredError } from "../../pos/shifts";
import { RefundRestock } from "../../refund/RefundRestock";
import { RefundWeight } from "../../refund/RefundWeight";
import { Stepper } from "../../register/Stepper";
import { usePos, useReadyPos } from "../../state/pos-provider";
import { useAsync } from "../../state/use-async";
import {
  Button,
  Chip,
  Field,
  Loading,
  PageScrollView,
  Row,
  Screen,
  Segmented,
  useShared,
} from "../../ui/components";
import { Text } from "../../ui/text";
import { font, radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

export default function RefundRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  if (pos.staff.role === "cashier") return <Redirect href="/register" />;
  return <RefundLoader />;
}

function RefundLoader() {
  const { ctx } = useReadyPos();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const { value } = useAsync(async () => {
    const [order, increment] = await Promise.all([
      getOrder(ctx, orderId),
      cashRoundingIncrement(ctx),
    ]);
    return { order, increment };
  }, [ctx, orderId]);
  return value ? <Refund order={value.order} increment={value.increment} /> : <Loading />;
}

type Method = Extract<PaymentMethod, "cash" | "card" | "qr" | "other">;

/** Refund units of a paid order's items (ADR 0025), with their tax worked out line by line. */
function Refund({ order, increment }: { order: Order; increment: number }) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, ctx, staff, catalog, stock } = useReadyPos();
  const router = useRouter();
  const left = refundableQuantities(order);
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const first = order.payments[0]?.method;
  const [method, setMethod] = useState<Method>(
    first === "cash" || first === "card" || first === "qr" ? first : "other",
  );
  const [reason, setReason] = useState("");
  /** Lines whose goods are written off (ADR 0040); the rest go back on the shelf. */
  const [writtenOff, setWrittenOff] = useState<ReadonlySet<string>>(new Set());
  // Asked only for items that track stock, on a till that shows stock.
  const tracked = new Set(
    stock.shown ? catalog.products.filter((p) => p.trackStock).map((p) => p.id) : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requests = [...counts].map(([lineId, quantity]) => ({ lineId, quantity }));
  const restock = new Map(
    order.lines
      .filter((line) => tracked.has(line.productId) && (counts.get(line.lineId) ?? 0) > 0)
      .map((line) => [line.lineId, !writtenOff.has(line.lineId)]),
  );
  const lines = refundLines(order, requests);
  const total = refundTotal(order, lines);
  const due = method === "cash" ? cashDue(total, { increment }) : null;
  const refundable = billableLines(order).filter((line) => (left.get(line.lineId) ?? 0) > 0);

  const confirm = async () => {
    setBusy(true);
    try {
      await refundOrder(ctx, staff.id, order.id, { lines: requests, method, reason, restock });
      router.back();
    } catch (caught) {
      setError(
        caught instanceof ShiftRequiredError
          ? t("shift.required")
          : t("common.error", {
              message: caught instanceof Error ? caught.message : String(caught),
            }),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <PageScrollView
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View style={styles.header}>
          <Text style={shared.title}>{t("refund.title")}</Text>
          <Button label={t("common.cancel")} variant="ghost" onPress={() => router.back()} />
        </View>
        {refundable.length === 0 ? (
          <Text style={shared.subtitle}>{t("refund.nothingLeft")}</Text>
        ) : null}
        {refundable.length > 0 ? (
          <View style={styles.row}>
            <Chip
              label={t("refund.everything")}
              onPress={() =>
                setCounts(
                  new Map(refundable.map((line) => [line.lineId, left.get(line.lineId) ?? 0])),
                )
              }
            />
          </View>
        ) : null}
        <View style={styles.lines}>
          {refundable.map((line) => {
            const most = left.get(line.lineId) ?? 0;
            const choose = (quantity: number) =>
              setCounts(new Map(counts).set(line.lineId, quantity));
            const asks = restock.has(line.lineId);
            const where = asks ? (
              <RefundRestock
                key="restock"
                name={line.name}
                restock={restock.get(line.lineId) ?? true}
                onChange={(back) => {
                  const next = new Set(writtenOff);
                  if (back) next.delete(line.lineId);
                  else next.add(line.lineId);
                  setWrittenOff(next);
                }}
              />
            ) : null;
            return line.unit ? (
              // Sold by weight or length (ADR 0039): part of the weight can be given back.
              <View key={line.lineId} style={[styles.line, styles.weighed]}>
                <View style={styles.weighedHead}>
                  <View style={styles.lineMain}>
                    <Text style={styles.lineName}>{line.name}</Text>
                    <Text style={shared.subtitle}>
                      {t("refund.leftMeasure", { quantity: formatQuantity(most, line.unit) })}
                    </Text>
                  </View>
                  <Chip
                    label={t("refund.all")}
                    selected={(counts.get(line.lineId) ?? 0) === most}
                    onPress={() => choose(most)}
                  />
                </View>
                <RefundWeight
                  value={counts.get(line.lineId) ?? 0}
                  left={most}
                  unit={line.unit}
                  onChange={choose}
                />
                {where}
              </View>
            ) : (
              <View key={line.lineId} style={[styles.line, styles.weighed]}>
                <View style={styles.weighedHead}>
                  <View style={styles.lineMain}>
                    <Text style={styles.lineName}>{line.name}</Text>
                    <Text style={shared.subtitle}>{t("refund.left", { count: most })}</Text>
                  </View>
                  <Stepper
                    value={counts.get(line.lineId) ?? 0}
                    min={0}
                    max={most}
                    onChange={choose}
                  />
                </View>
                {where}
              </View>
            );
          })}
        </View>
        <Segmented
          options={(["cash", "card", "qr", "other"] as const).map((value) => ({
            value,
            label: t(`payment.${value}`),
          }))}
          value={method}
          onChange={setMethod}
        />
        <Field
          label={t("refund.reason")}
          value={reason}
          onChangeText={setReason}
          testID="refund-reason"
        />
        <View style={styles.summary}>
          <Row label={t("refund.amount")} value={money(total)} strong={!due} />
          {due && due.rounding !== 0 ? (
            <Row label={t("checkout.rounding")} value={money(due.rounding)} muted />
          ) : null}
          {due ? <Row label={t("refund.cashBack")} value={money(due.due)} strong /> : null}
        </View>
        {error ? <Text style={shared.error}>{error}</Text> : null}
        <Button
          label={t("refund.confirm")}
          variant="danger"
          disabled={busy || lines.length === 0 || !reason.trim()}
          onPress={confirm}
          testID="refund-confirm"
        />
      </PageScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 560, alignSelf: "center" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  row: { flexDirection: "row" },
  lines: { gap: space.sm },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: c.surfaceMuted,
  },
  weighed: { flexDirection: "column", alignItems: "stretch" },
  weighedHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  lineMain: { flex: 1, gap: 2 },
  lineName: { fontSize: font.body, fontWeight: "600", color: c.text },
  summary: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.xs,
  },
}));
