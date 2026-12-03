import type { PaymentDisplay } from "@openkedai/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import type { PaymentResult } from "../pos/orders";
import {
  type AttemptView,
  cancelPayment,
  checkPayment,
  type PaymentDriver,
  resolvePayment,
} from "../pos/payments";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, useShared } from "../ui/components";
import { QrCode } from "../ui/QrCode";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles, useColors } from "../ui/use-theme";

/** How often the checkout asks how a waiting payment stands. */
const POLL_MS = 1500;

type Props = {
  attemptId: string;
  driver: PaymentDriver | null;
  /** Owners and managers may settle by hand a payment the provider can't answer about. */
  canResolve: boolean;
  onPaid: (result: PaymentResult | undefined) => void;
  /** Settled without money: back to the ways to pay. */
  onSettled: () => void;
};

/**
 * An integrated payment in progress (ADR 0027): what the customer should do (tap the card,
 * scan the QR), how it ended, and a way out. It keeps asking until the payment settles;
 * leaving the screen never loses it, since the attempt is stored on the device.
 */
export function PaymentWait({ attemptId, driver, canResolve, onPaid, onSettled }: Props) {
  const styles = useStyles();
  const c = useColors();
  const shared = useShared();
  const { t, money, ctx, setDisplayPayment } = useReadyPos();
  const [view, setView] = useState<AttemptView | null>(null);
  const [display, setDisplay] = useState<PaymentDisplay | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState("");
  const asking = useRef(false);
  const state = useRef<string | null>(null);
  // The parent's callback may change on every render; polling shouldn't restart for it.
  const paid = useRef(onPaid);
  paid.current = onPaid;

  const apply = useCallback((next: AttemptView) => {
    state.current = next.attempt.state;
    setView(next);
    if (next.outcome.state === "pending" && next.outcome.display) setDisplay(next.outcome.display);
    if (next.attempt.state === "recorded") paid.current(next.paid);
  }, []);

  const ask = useCallback(
    async (call: () => Promise<AttemptView>) => {
      if (asking.current) return;
      asking.current = true;
      try {
        apply(await call());
        setError(null);
      } catch (caught) {
        setError(
          t("common.error", { message: caught instanceof Error ? caught.message : String(caught) }),
        );
      } finally {
        asking.current = false;
      }
    },
    [apply, t],
  );

  useEffect(() => {
    // Without a driver, this only reads the stored attempt.
    const check = () =>
      ask(() =>
        checkPayment(ctx, driver ?? { start: idle, status: idle, cancel: idle }, attemptId),
      );
    void check();
    if (!driver) return;
    const timer = setInterval(() => {
      if (state.current === null || state.current === "pending") void check();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [ask, ctx, driver, attemptId]);

  // The customer display (ADR 0041): "pay on the card reader", or this payment's own QR.
  const pending = view?.attempt.state === "pending";
  const method = view?.attempt.method === "card" ? "card" : "qr";
  const partId = view?.attempt.partId;
  useEffect(() => {
    if (!pending) return;
    setDisplayPayment({
      method,
      ...(partId && { partId }),
      ...(method === "qr" && display?.qr && { qr: { kind: "payment", data: display.qr } }),
    });
  }, [pending, method, partId, display?.qr, setDisplayPayment]);

  if (!view) return <ActivityIndicator color={c.primary} />;
  const { attempt, outcome } = view;
  const settled =
    attempt.state === "declined" || attempt.state === "cancelled" || attempt.state === "abandoned";
  const act = async (call: () => Promise<AttemptView>) => {
    setBusy(true);
    await ask(call);
    setBusy(false);
  };

  return (
    <View style={styles.panel} testID="payment-wait">
      <Text style={styles.name}>{attempt.tenderName}</Text>
      <Text style={styles.amount}>{money(attempt.amount)}</Text>
      {attempt.state === "pending" && display?.qr ? (
        <View style={styles.qr}>
          <QrCode value={display.qr} size={240} testID="payment-qr" />
        </View>
      ) : null}
      <Text style={styles.message} testID="payment-status">
        {settled
          ? attempt.state === "declined" && outcome.state === "declined"
            ? outcome.reason
              ? t("pay.declined", { reason: outcome.reason })
              : t("pay.declinedNoReason")
            : attempt.state === "declined"
              ? t("pay.declinedNoReason")
              : t("pay.cancelled")
          : !driver
            ? t("pay.needsHub")
            : outcome.state === "unknown"
              ? t("pay.unknown", { reason: outcome.reason ?? "?" })
              : attempt.method === "card"
                ? t("pay.waitingCard")
                : display?.qr
                  ? t("pay.waitingQr")
                  : t("pay.waiting")}
      </Text>
      {error ? <Text style={shared.error}>{error}</Text> : null}

      {settled ? (
        <Button label={t("pay.tryAnother")} onPress={onSettled} testID="payment-again" />
      ) : (
        <>
          {driver ? (
            <Button
              label={t("pay.cancel")}
              variant="secondary"
              disabled={busy}
              onPress={() => act(() => cancelPayment(ctx, driver, attemptId))}
              testID="payment-cancel"
            />
          ) : null}
          {canResolve && (!driver || outcome.state === "unknown") ? (
            <View style={styles.resolve}>
              <Text style={styles.resolveTitle}>{t("pay.resolveTitle")}</Text>
              <Text style={shared.subtitle}>{t("pay.resolveHint")}</Text>
              <Field
                label={t("pay.resolveReference")}
                value={reference}
                onChangeText={setReference}
              />
              <View style={styles.buttons}>
                <Button
                  label={t("pay.resolvePaid")}
                  disabled={busy || !reference.trim()}
                  onPress={() =>
                    act(() => resolvePayment(ctx, attemptId, { paid: true, reference }))
                  }
                />
                <Button
                  label={t("pay.resolveNotPaid")}
                  variant="secondary"
                  disabled={busy}
                  onPress={() => act(() => resolvePayment(ctx, attemptId, { paid: false }))}
                />
              </View>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const idle = async () => ({ state: "unknown" as const });

const useStyles = makeStyles((c) => ({
  panel: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.md,
    alignItems: "stretch",
  },
  name: { fontSize: font.body, color: c.textMuted, textAlign: "center" },
  amount: {
    fontSize: font.hero,
    fontWeight: "700",
    textAlign: "center",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  qr: { alignItems: "center" },
  message: { fontSize: font.body, color: c.text, textAlign: "center", fontWeight: "600" },
  resolve: {
    gap: space.sm,
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingTop: space.md,
  },
  resolveTitle: { fontSize: font.body, fontWeight: "700", color: c.text },
  buttons: { flexDirection: "row", gap: space.sm, flexWrap: "wrap" },
}));
