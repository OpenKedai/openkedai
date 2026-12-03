import {
  type CashDue,
  checkTenderDetails,
  localize,
  type Money,
  type PosExtras,
  parseMoney,
  suggestCashTendered,
} from "@openkedai/core";
import type { Outlet } from "@openkedai/db";
import { useEffect, useState } from "react";
import { Image, View } from "react-native";
import type { Tender } from "../pos/orders";
import { useReadyPos } from "../state/pos-provider";
import { Button, Chip, Field, Row, Segmented, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, quietZone, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** `other`: the hub plugins' payment types (ADR 0018). */
type Method = "cash" | "card" | "qr" | "other";

type Props = {
  /** What is owed: the order's balance, or its part's on a split bill. */
  balance: Money;
  cash: CashDue;
  outlet: Outlet;
  tenders: PosExtras["tenders"];
  busy: boolean;
  onPay: (tender: Tender) => void;
  /** Starts an integrated payment (ADR 0027); absent when there is no hub to take it. */
  onStart?: ((tender: PosExtras["tenders"][number], amount?: Money) => void) | undefined;
  /** The part being paid on a split bill, for the customer display. */
  partId?: string | undefined;
};

/**
 * The ways to pay: cash with quick amounts, card, DuitNow QR, and the owner's and plugins'
 * payment types, some of them taken by a card reader or a QR through the hub.
 */
export function PayMethods({
  balance,
  cash,
  outlet,
  tenders,
  busy,
  onPay,
  onStart,
  partId,
}: Props) {
  const styles = useStyles();
  const shared = useShared();
  const { t, money, ctx, locale, setDisplayPayment } = useReadyPos();
  const [method, setMethod] = useState<Method>("cash");
  const [custom, setCustom] = useState("");
  const [reference, setReference] = useState("");
  const [last4, setLast4] = useState("");
  const [tenderId, setTenderId] = useState<string | null>(null);
  const tender = tenders.find((candidate) => candidate.id === tenderId) ?? tenders[0];
  const customAmount = custom ? parseMoney(custom, ctx.pack.currency.minorUnits) : null;
  const pay = (payment: Tender) => {
    onPay(payment);
    setCustom("");
    setReference("");
    setLast4("");
  };
  const details = tender ? checkTenderDetails(tender, { reference, last4 }) : {};
  const problem = "problem" in details ? details.problem : null;
  const badAmount = custom !== "" && (customAmount === null || customAmount <= 0);
  const tendered =
    method === "cash" && customAmount !== null && customAmount > 0 ? customAmount : null;
  const staticQr = method === "qr" && Boolean(outlet.duitNowQr);

  // The customer display follows the way to pay chosen, the cash typed and the shop's QR.
  useEffect(() => {
    setDisplayPayment({
      method,
      ...(partId && { partId }),
      ...(tendered !== null && { tendered }),
      ...(staticQr && { qr: { kind: "static" } }),
    });
  }, [method, partId, tendered, staticQr, setDisplayPayment]);

  return (
    <>
      <Segmented
        options={[
          { value: "cash" as const, label: t("checkout.cash") },
          { value: "card" as const, label: t("checkout.card") },
          { value: "qr" as const, label: t("checkout.qr") },
          ...(tenders.length > 0 ? [{ value: "other" as const, label: t("checkout.other") }] : []),
        ]}
        value={method}
        onChange={setMethod}
        testID="method"
      />

      {method === "cash" ? (
        <View style={styles.section}>
          {/* Normal weight: the amount due above is the one to read; this is its cash rounding. */}
          <Row label={t("checkout.cashDue")} value={money(cash.due)} />
          {cash.rounding !== 0 ? (
            <Row label={t("checkout.rounding")} value={money(cash.rounding)} muted />
          ) : null}
          <View style={styles.quick}>
            {/* Full-size buttons (48 high): the most tapped on the screen. */}
            {suggestCashTendered(cash.due).map((amount: Money) => (
              <Button
                key={amount}
                label={
                  amount === cash.due ? `${t("checkout.exact")} ${money(amount)}` : money(amount)
                }
                variant="secondary"
                onPress={() => pay({ method: "cash", tendered: amount })}
                style={styles.quickButton}
              />
            ))}
          </View>
          <Field
            label={t("checkout.tendered")}
            value={custom}
            onChangeText={setCustom}
            keyboardType="decimal-pad"
            testID="cash-tendered"
          />
          <Button
            label={t("checkout.payCash")}
            disabled={busy || customAmount === null || customAmount <= 0}
            onPress={() => customAmount !== null && pay({ method: "cash", tendered: customAmount })}
            testID="pay-cash"
          />
        </View>
      ) : null}

      {method === "card" ? (
        <View style={styles.section}>
          <Field
            label={t("checkout.amount")}
            value={custom}
            onChangeText={setCustom}
            placeholder={money(balance)}
            keyboardType="decimal-pad"
          />
          <Field label={t("checkout.reference")} value={reference} onChangeText={setReference} />
          <Button
            label={t("checkout.payCard")}
            disabled={busy || (custom !== "" && (customAmount === null || customAmount <= 0))}
            onPress={() =>
              pay({
                method: "card",
                ...(customAmount !== null && { amount: customAmount }),
                reference,
              })
            }
            testID="pay-card"
          />
        </View>
      ) : null}

      {method === "qr" ? (
        <View style={styles.section}>
          {outlet.duitNowQr ? (
            <>
              <Image source={{ uri: outlet.duitNowQr }} style={styles.qr} resizeMode="contain" />
              <Text style={shared.subtitle}>{t("checkout.qrHint")}</Text>
              <Text style={styles.qrAmount}>{money(balance)}</Text>
            </>
          ) : (
            <Text style={shared.subtitle}>{t("checkout.noQr")}</Text>
          )}
          <Field label={t("checkout.reference")} value={reference} onChangeText={setReference} />
          <Button
            label={t("checkout.payQr")}
            disabled={busy}
            onPress={() => pay({ method: "qr", reference })}
            testID="pay-qr"
          />
        </View>
      ) : null}

      {method === "other" && tender ? (
        <View style={styles.section}>
          <View style={styles.quick}>
            {tenders.map((candidate) => (
              <Chip
                key={candidate.id}
                label={localize(candidate.name, locale)}
                selected={candidate.id === tender.id}
                onPress={() => setTenderId(candidate.id)}
              />
            ))}
          </View>
          <Field
            label={t("checkout.amount")}
            value={custom}
            onChangeText={setCustom}
            placeholder={money(balance)}
            keyboardType="decimal-pad"
          />
          {tender.integrated ? (
            <>
              {onStart ? null : <Text style={shared.subtitle}>{t("pay.needsHub")}</Text>}
              <Button
                label={t("pay.start")}
                disabled={busy || badAmount || !onStart}
                onPress={() => onStart?.(tender, customAmount ?? undefined)}
                testID="pay-start"
              />
            </>
          ) : (
            <>
              {tender.reference !== "none" ? (
                <Field
                  label={t(
                    tender.reference === "required"
                      ? "checkout.referenceRequired"
                      : "checkout.reference",
                  )}
                  value={reference}
                  onChangeText={setReference}
                  error={problem === "referenceTooLong" ? t("pay.problem.referenceTooLong") : null}
                  testID="tender-reference"
                />
              ) : null}
              {tender.last4 !== "none" ? (
                <Field
                  label={t(tender.last4 === "required" ? "pay.last4Required" : "pay.last4")}
                  value={last4}
                  onChangeText={setLast4}
                  keyboardType="number-pad"
                  maxLength={4}
                  error={problem === "last4Invalid" ? t("pay.problem.last4Invalid") : null}
                  testID="tender-last4"
                />
              ) : null}
              <Button
                label={t("checkout.payWith", { name: localize(tender.name, locale) })}
                disabled={busy || badAmount || problem !== null}
                onPress={() =>
                  "problem" in details ||
                  pay({
                    method: tender.method,
                    ...(customAmount !== null && { amount: customAmount }),
                    ...details,
                    tender: { id: tender.id, name: localize(tender.name, locale) },
                  })
                }
                testID="pay-other"
              />
            </>
          )}
        </View>
      ) : null}
    </>
  );
}

const useStyles = makeStyles((c, scheme) => ({
  section: { gap: space.md },
  quick: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  quickButton: { flexGrow: 1 },
  // The shop's QR image on paper white. In dark, a white margin too (a quiet zone), so an image
  // cut tight to its code still scans; the picture keeps its 260 points.
  qr: {
    width: 260 + 2 * quietZone(scheme),
    height: 260 + 2 * quietZone(scheme),
    alignSelf: "center",
    backgroundColor: c.paper,
    borderWidth: quietZone(scheme),
    borderColor: c.paper,
  },
  qrAmount: {
    fontSize: font.hero,
    fontWeight: "700",
    textAlign: "center",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
}));
