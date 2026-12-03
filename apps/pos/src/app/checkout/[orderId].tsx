import {
  cashDue,
  extrasForChannel,
  localize,
  type Money,
  orderBalance,
  orderBill,
  orderParts,
  sum,
} from "@openkedai/core";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { PartPicker } from "../../checkout/PartPicker";
import { PayMethods } from "../../checkout/PayMethods";
import { PaymentWait } from "../../checkout/PaymentWait";
import { currentOutlet } from "../../pos/context";
import { missingFields, setOrderFields } from "../../pos/order-fields";
import {
  cashRoundingIncrement,
  getOrder,
  PaymentInProgressError,
  type PaymentResult,
  pay,
  type Tender,
} from "../../pos/orders";
import { startPayment, unsettledPayments } from "../../pos/payments";
import { printPaidReceipt } from "../../pos/printing";
import { currentShift, ShiftRequiredError, shiftsRequired } from "../../pos/shifts";
import { FieldsSheet } from "../../register/FieldsSheet";
import { usePos, useReadyPos } from "../../state/pos-provider";
import { useAsync } from "../../state/use-async";
import { Button, Loading, PageScrollView, Row, Screen, useShared } from "../../ui/components";
import { haptic } from "../../ui/haptics";
import { Text } from "../../ui/text";
import { font, radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

export default function CheckoutRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <Checkout />;
}

function Checkout() {
  const styles = useStyles();
  const shared = useShared();
  const pos = useReadyPos();
  const { t, money, ctx, staff, setCurrentOrderId, printing, extras, locale } = pos;
  const { setDisplayPayment, showThanks } = pos;
  /** Takes integrated payments through the hub; null without one. */
  const driver = pos.payments;
  const router = useRouter();
  /** Two columns from this width: a landscape tablet, not an iPad in portrait. */
  const wide = useWindowDimensions().width >= 900;
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const { value, setValue, reload } = useAsync(async () => {
    const [order, outlet, increment] = await Promise.all([
      getOrder(ctx, orderId),
      currentOutlet(ctx),
      cashRoundingIncrement(ctx),
    ]);
    return { order, outlet, increment };
  }, [ctx, orderId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Null until checked: no way to pay is shown before then, nor while a shift is needed.
  const [needsShift, setNeedsShift] = useState<boolean | null>(null);
  const [detailing, setDetailing] = useState(false);
  const [partId, setPartId] = useState<string | null>(null);
  /** The part just paid in full on a split bill, with its receipt. */
  const [paidPart, setPaidPart] = useState<string | null>(null);
  /** An integrated payment waiting for an answer (ADR 0027), possibly from before a restart. */
  const [attemptId, setAttemptId] = useState<string | null>(null);

  // Leaving checkout takes the payment off the customer display (ADR 0041).
  useEffect(() => () => setDisplayPayment(null), [setDisplayPayment]);

  // Checked again when coming back from opening a shift or splitting the bill.
  useFocusEffect(
    useCallback(() => {
      void reload();
      void (async () => {
        setNeedsShift((await shiftsRequired(ctx)) && !(await currentShift(ctx)));
        setAttemptId((await unsettledPayments(ctx, orderId))[0]?.id ?? null);
      })();
    }, [ctx, reload, orderId]),
  );

  if (!value) return <Loading />;
  const { order, outlet, increment } = value;
  const bill = orderBill(order);
  const parts = orderParts(order);
  const open = parts.filter((part) => !part.closed);
  const part = open.find((candidate) => candidate.partId === partId) ?? open[0];
  const balance = part ? part.balance : orderBalance(order);
  const cash = cashDue(balance, { increment });
  const missing = missingFields(order, extras);
  const fields = extrasForChannel(extras, order.channel).orderFields;
  const payments = part ? order.payments.filter((p) => p.partId === part.partId) : order.payments;

  /** After a payment: print, then the receipt, or what is left to pay. */
  function afterPayment(result: PaymentResult) {
    haptic.success();
    // Printing happens in the background; a missing or offline printer never holds up the sale.
    void printPaidReceipt(ctx, printing, result).catch(() => undefined);
    if (result.closed || result.partClosed) {
      const partPayments = result.order.payments.filter(
        (payment) => !result.partClosed || payment.partId === result.partClosed,
      );
      showThanks({
        paid: sum(partPayments.map((payment) => payment.amount)),
        change: result.change,
      });
    }
    if (result.closed) {
      setCurrentOrderId(null);
      router.replace(
        result.partClosed
          ? `/receipt/${order.id}?part=${result.partClosed}`
          : `/receipt/${order.id}`,
      );
      return;
    }
    setPaidPart(result.partClosed ?? null);
    setValue({ order: result.order, outlet, increment });
  }

  async function attempt(run: () => Promise<void>) {
    if (missing.length > 0) return setDetailing(true);
    setBusy(true);
    try {
      await run();
      setError(null);
    } catch (caught) {
      if (caught instanceof ShiftRequiredError) setNeedsShift(true);
      else if (caught instanceof PaymentInProgressError) {
        setAttemptId(caught.attemptId);
        setError(t("pay.inProgress"));
      } else
        setError(
          t("common.error", { message: caught instanceof Error ? caught.message : String(caught) }),
        );
    } finally {
      setBusy(false);
    }
  }

  const take = (payment: Tender) =>
    attempt(async () => afterPayment(await pay(ctx, staff.id, order.id, payment, part?.partId)));

  const start = (tender: (typeof extras.tenders)[number], amount?: Money) =>
    attempt(async () => {
      if (!driver) return;
      const view = await startPayment(
        ctx,
        driver,
        staff.id,
        order.id,
        { ...tender, name: localize(tender.name, locale) },
        { ...(amount !== undefined && { amount }), ...(part && { partId: part.partId }) },
      );
      setAttemptId(view.attempt.id);
    });

  const settled = async () => {
    setAttemptId(null);
    setError(null);
    await reload();
  };

  return (
    <Screen>
      <PageScrollView
        contentContainerStyle={[styles.page, wide && styles.pageWide]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View style={styles.header}>
          <Text style={shared.title}>{t("checkout.title")}</Text>
          <View style={styles.headerActions}>
            {order.payments.length === 0 && !attemptId ? (
              <Button
                label={order.split ? t("checkout.changeSplit") : t("checkout.split")}
                variant="secondary"
                // Full size where there's room, like the register's top bar.
                size={wide ? "normal" : "small"}
                onPress={() => router.push(`/split/${order.id}`)}
                testID="checkout-split"
              />
            ) : null}
            <Button label={t("common.cancel")} variant="ghost" onPress={() => router.back()} />
          </View>
        </View>
        {/* Landscape tablets: the amounts on the left, the ways to pay on the right. */}
        <View style={[styles.columns, wide && styles.columnsWide]}>
          <View style={[styles.column, wide && styles.columnWide]}>
            {paidPart ? (
              <View style={styles.paid}>
                <Text style={styles.paidText}>
                  {t("checkout.partPaid", {
                    number: parts.find((entry) => entry.partId === paidPart)?.number ?? 0,
                  })}
                </Text>
                <Button
                  label={t("checkout.viewReceipt")}
                  variant="secondary"
                  size="small"
                  onPress={() => router.push(`/receipt/${order.id}?part=${paidPart}`)}
                />
              </View>
            ) : null}
            {parts.length > 0 ? (
              <PartPicker parts={parts} selected={part?.partId ?? null} onSelect={setPartId} />
            ) : null}
            <View style={styles.summary}>
              <Row label={t("cart.total")} value={money(part ? part.total : bill.total)} />
              {payments.map((payment) => (
                <Row
                  key={payment.paymentId}
                  label={payment.tender?.name ?? t(`payment.${payment.method}`)}
                  value={`−${money(payment.amount)}`}
                  muted
                />
              ))}
              {/* The amount to collect, large enough to read across the counter. */}
              <View style={styles.due}>
                <Text style={styles.dueLabel}>{t("checkout.due")}</Text>
                <Text style={styles.dueAmount} testID="amount-due">
                  {money(balance)}
                </Text>
              </View>
            </View>

            {needsShift ? (
              <View style={styles.notice}>
                <Text style={styles.noticeText}>{t("shift.required")}</Text>
                <Button
                  label={t("register.openShift")}
                  onPress={() => router.push("/shift")}
                  testID="checkout-open-shift"
                />
              </View>
            ) : null}

            {missing.length > 0 ? (
              <View style={styles.notice}>
                <Text style={styles.noticeText}>
                  {t("checkout.missingFields", {
                    fields: missing.map((field) => localize(field.label, locale)).join(", "),
                  })}
                </Text>
                <Button
                  label={t("fields.button")}
                  onPress={() => setDetailing(true)}
                  testID="checkout-details"
                />
              </View>
            ) : null}
          </View>
          <View style={[styles.column, wide && styles.columnWide]}>
            {attemptId ? (
              <PaymentWait
                attemptId={attemptId}
                driver={driver}
                canResolve={staff.role !== "cashier"}
                onPaid={(result) => {
                  setAttemptId(null);
                  if (result) afterPayment(result);
                  else void reload();
                }}
                onSettled={settled}
              />
            ) : needsShift === false ? (
              <PayMethods
                key={part?.partId ?? "whole"}
                balance={balance}
                cash={cash}
                outlet={outlet}
                tenders={extras.tenders}
                busy={busy}
                onPay={take}
                onStart={driver ? start : undefined}
                partId={part?.partId}
              />
            ) : null}
            {error ? <Text style={shared.error}>{error}</Text> : null}
          </View>
        </View>
      </PageScrollView>
      <FieldsSheet
        visible={detailing}
        order={order}
        fields={fields}
        onClose={() => setDetailing(false)}
        onSave={async (values) => {
          const saved = await setOrderFields(ctx, staff.id, order.id, values, locale);
          setValue({ order: saved, outlet, increment });
          setDetailing(false);
        }}
      />
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 560, alignSelf: "center" },
  pageWide: { maxWidth: 1040 },
  columns: { gap: space.lg },
  columnsWide: { flexDirection: "row", alignItems: "flex-start" },
  column: { gap: space.lg },
  columnWide: { flex: 1 },
  due: {
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingTop: space.sm,
    marginTop: space.xs,
  },
  dueLabel: { fontSize: font.body, fontWeight: "600", color: c.textMuted },
  dueAmount: {
    fontSize: font.hero,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: space.sm },
  summary: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.xs,
  },
  notice: {
    backgroundColor: c.primarySoft,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.md,
  },
  noticeText: { fontSize: font.body, color: c.text, fontWeight: "600" },
  paid: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    backgroundColor: c.successSoft,
    borderRadius: radius.md,
    padding: space.md,
  },
  paidText: { flex: 1, fontSize: font.body, color: c.text, fontWeight: "600" },
}));
