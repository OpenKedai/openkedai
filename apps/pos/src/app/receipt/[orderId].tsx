import { buildReceipt, formatRate, orderParts, sum } from "@openkedai/core";
import { listStaff } from "@openkedai/db";
import { dateTime } from "@openkedai/escpos";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { currentOutlet, scopeOf } from "../../pos/context";
import { getOrder } from "../../pos/orders";
import { printReceipt } from "../../pos/printing";
import { measureText } from "../../register/weight-text";
import { usePos, useReadyPos } from "../../state/pos-provider";
import { useAsync } from "../../state/use-async";
import { Button, Chip, Loading, PageScrollView, Row, Screen } from "../../ui/components";
import { QrCode } from "../../ui/QrCode";
import { Text } from "../../ui/text";
import { font, radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

export default function ReceiptRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <ReceiptScreen />;
}

/** The receipt on screen. Printing comes in M4 from the same receipt data. */
function ReceiptScreen() {
  const styles = useStyles();
  const {
    t,
    money,
    unitPrice,
    ctx,
    printing,
    extras,
    locale,
    staff: me,
    dataVersion,
  } = useReadyPos();
  const [printMessage, setPrintMessage] = useState<string | null>(null);
  const router = useRouter();
  const params = useLocalSearchParams<{ orderId: string; part?: string }>();
  const { orderId } = params;
  const [partId, setPartId] = useState<string | undefined>(params.part);
  const { value, reload } = useAsync(async () => {
    const [order, outlet, staff] = await Promise.all([
      getOrder(ctx, orderId),
      currentOutlet(ctx),
      listStaff(ctx.db, scopeOf(ctx)),
    ]);
    // A split bill shows one part's receipt at a time: the one asked for, or the first paid.
    const paid = orderParts(order).filter((part) => part.closed);
    const shown = paid.find((part) => part.partId === partId) ?? paid[0];
    const receipt = buildReceipt(
      order,
      outlet,
      new Map(staff.map((member) => [member.id, member.name])),
      { receiptBlocks: extras.receiptBlocks, language: locale, currency: ctx.pack.currency },
      shown ? { partId: shown.partId } : {},
    );
    return { order, receipt, paid, shown };
  }, [ctx, orderId, extras, locale, partId, dataVersion]);
  // Back from a refund: show it.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  if (!value) return <Loading />;
  const { order, receipt, paid, shown } = value;
  const refunded = sum(order.refunds.map((refund) => refund.amount));
  const issued = dateTime(receipt.issuedAt);

  return (
    <Screen>
      <PageScrollView contentContainerStyle={styles.page}>
        {paid.length > 1 ? (
          <View style={styles.parts}>
            {paid.map((part) => (
              <Chip
                key={part.partId}
                label={t("split.part", { number: part.number })}
                selected={part.partId === shown?.partId}
                onPress={() => setPartId(part.partId)}
              />
            ))}
          </View>
        ) : null}
        <View style={styles.paper} testID="receipt">
          <Text style={styles.outlet}>{receipt.outletName}</Text>
          {receipt.outletAddress ? (
            <Text style={styles.centre}>{receipt.outletAddress}</Text>
          ) : null}
          {receipt.outletPhone ? <Text style={styles.centre}>{receipt.outletPhone}</Text> : null}
          {receipt.taxRegistrationNumber ? (
            <Text style={styles.centre}>
              {t("receipt.sst", { number: receipt.taxRegistrationNumber })}
            </Text>
          ) : null}
          {receipt.header ? <Text style={styles.centre}>{receipt.header}</Text> : null}
          <View style={styles.rule} />
          {receipt.receiptNumber ? (
            <Text style={styles.meta}>
              {t("receipt.number", { number: receipt.receiptNumber })}
            </Text>
          ) : null}
          <Text style={styles.meta}>{issued}</Text>
          {receipt.fields?.map((field) => (
            <Text key={field.label} style={styles.meta}>
              {field.label}: {field.value}
            </Text>
          ))}
          <Text style={styles.meta}>{t("receipt.staff", { name: receipt.staffName })}</Text>
          {/* No channel line on a retail sale with no table, as on the printed receipt (ADR 0038). */}
          {receipt.channel === "retail" && !receipt.tableNumber ? null : (
            <Text style={styles.meta}>
              {t(`channel.${receipt.channel}`)}
              {receipt.tableNumber
                ? ` · ${t("receipt.table", { number: receipt.tableNumber })}`
                : ""}
            </Text>
          )}
          {receipt.part ? (
            <Text style={styles.partLabel}>
              {receipt.part.seat === undefined
                ? t("receipt.part", { number: receipt.part.number, count: receipt.part.count })
                : t("receipt.seatPart", {
                    seat: receipt.part.seat,
                    number: receipt.part.number,
                    count: receipt.part.count,
                  })}
            </Text>
          ) : null}
          <View style={styles.rule} />
          {receipt.lines.map((line) => (
            <View key={line.lineId} style={styles.line}>
              <Row
                label={`${line.unit ? "" : `${line.quantity} × `}${line.name}${line.portion ? ` (${line.portion.units}/${line.portion.of})` : ""}`}
                value={money(line.amount)}
              />
              {line.unit && line.unitPrice !== undefined ? (
                <Text style={styles.detail}>
                  {measureText({ ...line, unitPrice: line.unitPrice }, unitPrice)}
                </Text>
              ) : null}
              {line.modifiers.length > 0 ? (
                <Text style={styles.detail}>{line.modifiers.join(", ")}</Text>
              ) : null}
            </View>
          ))}
          <View style={styles.rule} />
          {receipt.part && receipt.part.by !== "items" ? (
            <>
              <Row label={t("receipt.billTotal")} value={money(receipt.part.billTotal)} />
              <View style={styles.rule} />
            </>
          ) : null}
          <Row label={t("cart.subtotal")} value={money(receipt.subtotal)} />
          {receipt.discountTotal > 0 ? (
            <Row label={t("cart.discount")} value={`−${money(receipt.discountTotal)}`} />
          ) : null}
          {receipt.serviceCharge.amount > 0 ? (
            <Row
              label={t("cart.serviceCharge", {
                rate: formatRate(receipt.serviceCharge.rateBasisPoints),
              })}
              value={money(receipt.serviceCharge.amount)}
            />
          ) : null}
          {receipt.taxes
            .filter((tax) => tax.tax > 0)
            .map((tax) => (
              <Row
                key={tax.code}
                label={t("cart.tax", { code: tax.code, rate: formatRate(tax.rateBasisPoints) })}
                value={money(tax.tax)}
              />
            ))}
          <Row label={t("cart.total")} value={money(receipt.total)} strong />
          {receipt.rounding !== 0 ? (
            <Row label={t("receipt.rounding")} value={money(receipt.rounding)} />
          ) : null}
          {receipt.tenders.map((tender) => (
            <Row
              key={tender.paymentId}
              label={tender.name ?? t(`payment.${tender.method}`)}
              value={money(tender.tendered ?? tender.amount)}
            />
          ))}
          {receipt.change > 0 ? (
            <Row label={t("receipt.change")} value={money(receipt.change)} />
          ) : null}
          {receipt.taxes.length > 0 ? (
            <>
              <View style={styles.rule} />
              <Text style={styles.meta}>{t("receipt.taxSummary")}</Text>
              {receipt.taxes.map((tax) => (
                <Row
                  key={`summary-${tax.code}`}
                  label={t("receipt.taxLine", {
                    code: tax.code,
                    rate: formatRate(tax.rateBasisPoints),
                    amount: money(tax.taxableAmount),
                  })}
                  value={money(tax.tax)}
                  muted
                />
              ))}
            </>
          ) : null}
          <View style={styles.rule} />
          <Text style={styles.centre}>{receipt.footer || t("receipt.thanks")}</Text>
          {receipt.blocks?.map((block) => (
            <View key={block.id} style={styles.block}>
              {block.text ? <Text style={styles.centre}>{block.text}</Text> : null}
              {block.qr ? <QrCode value={block.qr} size={140} /> : null}
            </View>
          ))}
        </View>
        {refunded > 0 ? (
          <Text style={styles.centre}>{t("refund.done", { amount: money(refunded) })}</Text>
        ) : null}
        <Button
          label={t("receipt.print")}
          variant="secondary"
          onPress={async () => {
            const queued = await printReceipt(
              ctx,
              printing,
              orderId,
              shown ? { partId: shown.partId } : {},
            );
            setPrintMessage(t(queued > 0 ? "receipt.printQueued" : "receipt.noPrinter"));
          }}
          testID="print-receipt"
        />
        {printMessage ? <Text style={styles.centre}>{printMessage}</Text> : null}
        {order.status === "closed" && me.role !== "cashier" ? (
          <Button
            label={t("refund.button")}
            variant="secondary"
            onPress={() => router.push(`/refund/${orderId}`)}
            testID="refund"
          />
        ) : null}
        <Button
          label={t("receipt.newOrder")}
          onPress={() => router.dismissTo("/register")}
          testID="new-order"
        />
      </PageScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 480, alignSelf: "center" },
  paper: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.xs,
  },
  outlet: { fontSize: font.title, fontWeight: "700", textAlign: "center", color: c.text },
  centre: { fontSize: font.small, textAlign: "center", color: c.textMuted },
  meta: { fontSize: font.small, color: c.textMuted },
  rule: { height: 1, backgroundColor: c.border, marginVertical: space.sm },
  block: { gap: space.sm, marginTop: space.md },
  parts: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  partLabel: { fontSize: font.small, fontWeight: "700", color: c.text },
  line: { gap: 2 },
  detail: { fontSize: font.small, color: c.textMuted, paddingLeft: space.md },
}));
