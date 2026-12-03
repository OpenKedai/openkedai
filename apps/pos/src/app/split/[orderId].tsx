import {
  type BillPart,
  type Money,
  type Order,
  type OrderSplit,
  orderBill,
  orderParts,
  parseMoney,
  splitProblem,
} from "@openkedai/core";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { getOrder } from "../../pos/orders";
import {
  amountSplit,
  equalSplit,
  type ItemAssignment,
  itemsSplit,
  seatSplit,
  splitBill,
  startingAssignment,
  unsplitBill,
} from "../../pos/split";
import { Stepper } from "../../register/Stepper";
import { ItemsSplit } from "../../split/ItemsSplit";
import { usePos, useReadyPos } from "../../state/pos-provider";
import { useAsync } from "../../state/use-async";
import {
  Button,
  Field,
  Loading,
  PageScrollView,
  Row,
  Screen,
  Segmented,
  useShared,
} from "../../ui/components";
import { Text } from "../../ui/text";
import { radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

export default function SplitRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <SplitLoader />;
}

function SplitLoader() {
  const { ctx } = useReadyPos();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const { value: order } = useAsync(() => getOrder(ctx, orderId), [ctx, orderId]);
  return order ? <Split order={order} /> : <Loading />;
}

type Mode = "equal" | "items" | "seats" | "amount";

/** Split the bill (ADR 0025): equally, by items, by seat, or by amounts. */
function Split({ order }: { order: Order }) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, ctx, staff } = useReadyPos();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("equal");
  const [count, setCount] = useState(2);
  const [amounts, setAmounts] = useState<string[]>([""]);
  const [assignment, setAssignment] = useState<ItemAssignment>(() => startingAssignment(order));
  const [error, setError] = useState<string | null>(null);
  const minorUnits = ctx.pack.currency.minorUnits;

  // A fresh split (new part ids) whenever the choice changes; only saved when valid.
  const split = useMemo((): OrderSplit | null => {
    if (mode === "equal") return equalSplit(count);
    if (mode === "seats") return seatSplit(order);
    if (mode === "items") return itemsSplit(order, assignment, count);
    const parsed = amounts.map((text) => parseMoney(text, minorUnits));
    if (parsed.some((amount) => amount === null)) return null;
    return amountSplit(parsed as Money[]);
  }, [mode, count, amounts, assignment, order, minorUnits]);
  const problem = split ? splitProblem(order, split) : "missing";
  const parts: BillPart[] =
    split && !problem ? orderParts({ ...order, split: { ...split, closed: {} } }) : [];

  const save = async () => {
    if (!split || problem) return;
    try {
      await splitBill(ctx, staff.id, order.id, split);
      // Back to the checkout it came from, or on to one (from the register's order actions).
      router.dismissTo(`/checkout/${order.id}`);
    } catch (caught) {
      setError(
        t("common.error", { message: caught instanceof Error ? caught.message : String(caught) }),
      );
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
          <Text style={shared.title}>{t("split.title")}</Text>
          <Button label={t("common.cancel")} variant="ghost" onPress={() => router.back()} />
        </View>
        <Row label={t("cart.total")} value={money(orderBill(order).total)} strong />
        <Segmented
          options={(["equal", "items", "seats", "amount"] as const).map((value) => ({
            value,
            label: t(`split.by.${value}`),
          }))}
          value={mode}
          onChange={setMode}
          testID="split-by"
        />
        {mode === "equal" || mode === "items" ? (
          <View style={styles.group}>
            <Text style={shared.label}>{t("split.parts")}</Text>
            <Stepper
              value={count}
              min={2}
              max={20}
              onChange={(next) => {
                setCount(next);
                // Units on a part that no longer exists go to the last one.
                setAssignment(
                  new Map(
                    [...assignment].map(([lineId, units]) => [
                      lineId,
                      units === "shared" ? units : units.map((index) => Math.min(index, next - 1)),
                    ]),
                  ),
                );
              }}
            />
          </View>
        ) : null}
        {mode === "items" ? (
          <ItemsSplit
            order={order}
            count={count}
            assignment={assignment}
            onChange={setAssignment}
          />
        ) : null}
        {mode === "seats" && !split ? (
          <Text style={shared.subtitle}>{t("split.noSeats")}</Text>
        ) : null}
        {mode === "amount" ? (
          <View style={styles.group}>
            {amounts.map((text, index) => (
              <Field
                // biome-ignore lint/suspicious/noArrayIndexKey: parts are numbered by position
                key={index}
                label={t("split.partAmount", { number: index + 1 })}
                value={text}
                onChangeText={(value) =>
                  setAmounts(amounts.map((old, i) => (i === index ? value : old)))
                }
                keyboardType="decimal-pad"
                testID={`split-amount-${index + 1}`}
              />
            ))}
            <View style={styles.row}>
              <Button
                label={t("split.addPart")}
                variant="secondary"
                disabled={amounts.length >= 19}
                onPress={() => setAmounts([...amounts, ""])}
                style={styles.flex}
              />
              {amounts.length > 1 ? (
                <Button
                  label={t("split.removePart")}
                  variant="secondary"
                  onPress={() => setAmounts(amounts.slice(0, -1))}
                  style={styles.flex}
                />
              ) : null}
            </View>
            <Text style={shared.subtitle}>
              {t("split.restHint", { number: amounts.length + 1 })}
            </Text>
          </View>
        ) : null}

        {parts.length > 0 ? (
          <View style={styles.preview} testID="split-preview">
            {parts.map((part) => (
              <Row
                key={part.partId}
                label={
                  part.seat === undefined
                    ? t("split.part", { number: part.number })
                    : t("split.seatPart", { number: part.number, seat: part.seat })
                }
                value={money(part.total)}
              />
            ))}
          </View>
        ) : problem && problem !== "missing" ? (
          <Text style={shared.subtitle}>{t("split.incomplete")}</Text>
        ) : null}
        {error ? <Text style={shared.error}>{error}</Text> : null}
        <Button
          label={t("split.save")}
          disabled={parts.length === 0}
          onPress={save}
          testID="split-save"
        />
        {order.split && order.payments.length === 0 ? (
          <Button
            label={t("split.undo")}
            variant="secondary"
            onPress={async () => {
              await unsplitBill(ctx, staff.id, order.id);
              router.back();
            }}
          />
        ) : null}
      </PageScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 640, alignSelf: "center" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  group: { gap: space.sm },
  row: { flexDirection: "row", gap: space.md },
  flex: { flex: 1 },
  preview: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.xs,
  },
}));
