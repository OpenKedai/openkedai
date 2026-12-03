import { formatRate, type Order, orderBill, ZERO } from "@openkedai/core";
import { useEffect, useRef } from "react";
import { ScrollView, View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Button, Row, useShared } from "../ui/components";
import { FadeIn } from "../ui/motion";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { measureText } from "./weight-text";

type Props = {
  order: Order | null;
  /** Room under the buttons for the home indicator; the panel's white runs to the edge. */
  bottomInset?: number;
  /** Staff names by id, to show who sold a line when it isn't who added it (ADR 0034). */
  names: Record<string, string>;
  onLine: (lineId: string) => void;
  onDiscount: () => void;
  /** Split, print the bill, move items or tables, merge, cancel (ADR 0025). */
  onActions: () => void;
  onHold: () => void;
  onCharge: () => void;
  /** Items waiting to go to the kitchen; the button shows only when there are some. */
  kitchenCount: number;
  onSendToKitchen: () => void;
  /** Opens the order's extra details; absent when no plugin asks for any (ADR 0018). */
  onDetails?: () => void;
};

/** The order being rung up: its lines, totals and the actions to finish it. */
export function CartPanel({
  order,
  bottomInset = 0,
  names,
  onLine,
  onDiscount,
  onActions,
  onHold,
  onCharge,
  kitchenCount,
  onSendToKitchen,
  onDetails,
}: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, unitPrice } = usePos();
  const lines = order?.lines.filter((line) => !line.voided && !line.moved) ?? [];
  const bill = order ? orderBill(order) : null;
  // Lines already in the cart when it appears don't animate; ones added afterwards fade in.
  const seen = useRef<Set<string> | null>(null);
  const ids = lines.map((line) => line.lineId).join();
  useEffect(() => {
    seen.current = new Set(ids.split(","));
  }, [ids]);

  return (
    <View style={[styles.panel, { paddingBottom: space.lg + bottomInset }]}>
      <ScrollView
        style={styles.lines}
        contentContainerStyle={styles.linesContent}
        keyboardShouldPersistTaps="handled"
      >
        {lines.length === 0 ? <Text style={shared.subtitle}>{t("register.emptyCart")}</Text> : null}
        {lines.map((line) => {
          const billLine = bill?.lines.find((candidate) => candidate.id === line.lineId);
          return (
            <FadeIn
              key={line.lineId}
              animate={seen.current !== null && !seen.current.has(line.lineId)}
            >
              <Tap
                accessibilityRole="button"
                onPress={() => onLine(line.lineId)}
                style={styles.line}
              >
                <View style={styles.lineMain}>
                  <Text style={styles.lineName}>
                    {line.unit ? line.name : `${line.quantity} × ${line.name}`}
                  </Text>
                  {line.unit ? (
                    <Text style={styles.lineMeasure}>{measureText(line, unitPrice)}</Text>
                  ) : null}
                  {line.modifiers.length > 0 ? (
                    <Text style={styles.lineDetail}>
                      {line.modifiers.map((modifier) => modifier.name).join(", ")}
                    </Text>
                  ) : null}
                  {line.note ? <Text style={styles.lineDetail}>“{line.note}”</Text> : null}
                  {line.seat ? (
                    <Text style={styles.lineDetail}>{t("cart.seat", { seat: line.seat })}</Text>
                  ) : null}
                  {line.soldBy && line.soldBy !== line.added.by ? (
                    <Text style={styles.lineDetail}>
                      {t("cart.soldBy", { name: names[line.soldBy] ?? "?" })}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.lineAmount}>{billLine ? money(billLine.amount) : ""}</Text>
              </Tap>
            </FadeIn>
          );
        })}
        {order?.fields?.map((field) => (
          <Text key={field.fieldId} style={styles.lineDetail}>
            {field.label}: {field.value}
          </Text>
        ))}
      </ScrollView>
      {bill && order ? (
        <View style={styles.totals}>
          <Row label={t("cart.subtotal")} value={money(bill.itemsTotal)} />
          {bill.discountTotal > 0 ? (
            <Row label={t("cart.discount")} value={`−${money(bill.discountTotal)}`} />
          ) : null}
          {bill.serviceCharge > 0 ? (
            <Row
              label={t("cart.serviceCharge", { rate: formatRate(order.serviceChargeBasisPoints) })}
              value={money(bill.serviceCharge)}
            />
          ) : null}
          {bill.taxes
            .filter((tax) => tax.tax > 0)
            .map((tax) => (
              <Row
                key={tax.code}
                label={t("cart.tax", { code: tax.code, rate: formatRate(tax.rateBasisPoints) })}
                value={money(tax.tax)}
                muted={order.pricing === "inclusive"}
              />
            ))}
          <Row label={t("cart.total")} value={money(bill.total)} strong />
          {order.split ? (
            <Text style={styles.lineDetail}>
              {t("actions.isSplit", { count: order.split.parts.length })}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={t("cart.billDiscount")}
          variant="secondary"
          onPress={onDiscount}
          disabled={lines.length === 0}
          style={styles.small}
        />
        {onDetails ? (
          <Button
            label={t("fields.button")}
            variant="secondary"
            onPress={onDetails}
            disabled={!order}
            style={styles.small}
            testID="order-details"
          />
        ) : null}
        <Button
          label={t("register.more")}
          variant="secondary"
          onPress={onActions}
          disabled={!order}
          style={styles.small}
          testID="order-actions"
        />
        <Button
          label={t("register.hold")}
          variant="secondary"
          onPress={onHold}
          disabled={!order}
          style={styles.small}
        />
      </View>
      {kitchenCount > 0 ? (
        <Button
          label={t("register.sendToKitchen", { count: kitchenCount })}
          variant="secondary"
          onPress={onSendToKitchen}
          testID="send-to-kitchen"
        />
      ) : null}
      <Button
        label={t("register.charge", { amount: money(bill?.total ?? ZERO) })}
        onPress={onCharge}
        disabled={!bill || bill.total <= 0}
        testID="charge"
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { flex: 1, backgroundColor: c.surface, padding: space.lg, gap: space.md },
  lines: { flex: 1 },
  linesContent: { gap: space.sm },
  line: {
    flexDirection: "row",
    gap: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: c.surfaceMuted,
  },
  lineMain: { flex: 1, gap: 2 },
  lineName: { fontSize: font.body, fontWeight: "600", color: c.text },
  lineDetail: { fontSize: font.small, color: c.textMuted },
  lineMeasure: { fontSize: font.small, color: c.textMuted, fontVariant: ["tabular-nums"] },
  lineAmount: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  totals: { gap: 2, borderTopWidth: 1, borderTopColor: c.border, paddingTop: space.md },
  // Each button as wide as its label and the row shared out, so "Bill discount" stays on one
  // line; a fourth button (Details) wraps to another row rather than squeezing them.
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  small: { flexGrow: 1, paddingHorizontal: space.md },
}));
