import { parseMoney, type ShiftReport, ZERO } from "@openkedai/core";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { currentOutlet } from "../pos/context";
import { printShiftReport, shiftReportContext } from "../pos/printing";
import {
  closeShift,
  currentShift,
  moveCash,
  openShift,
  recentShifts,
  reportFor,
} from "../pos/shifts";
import { CashMovementSheet } from "../shift/CashMovementSheet";
import { CloseShiftSheet } from "../shift/CloseShiftSheet";
import { ReportView } from "../shift/ReportView";
import { usePos, useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Field, Loading, PageScrollView, Screen, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export default function ShiftRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff) return <Redirect href="/" />;
  return <ShiftScreen />;
}

/** Open a shift, move cash, see the X-report, count and close, and look back at Z-reports. */
function ShiftScreen() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, staff, printing } = useReadyPos();
  const router = useRouter();
  const { value, reload } = useAsync(async () => {
    const [shift, outlet, context, history] = await Promise.all([
      currentShift(ctx),
      currentOutlet(ctx),
      shiftReportContext(ctx, t),
      staff.role === "cashier" ? Promise.resolve([]) : recentShifts(ctx, 10),
    ]);
    const report = shift ? await reportFor(ctx, shift.id) : null;
    return { report, blind: outlet.shiftBlindClose, context, history };
  }, [ctx, t, staff.role]);
  const [float, setFloat] = useState("");
  const [moving, setMoving] = useState<"in" | "out" | null>(null);
  const [closing, setClosing] = useState(false);
  /** A closed shift's Z-report being shown: just closed, or picked from the history. */
  const [viewing, setViewing] = useState<ShiftReport | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
      setError(null);
    } catch (caught) {
      setError(
        t("common.error", { message: caught instanceof Error ? caught.message : String(caught) }),
      );
    }
  };

  const print = (shiftId: string) =>
    run(async () => {
      const queued = await printShiftReport(ctx, printing, shiftId);
      setMessage(queued > 0 ? t("shift.printed") : t("shift.noPrinter"));
    });

  if (!value) return <Loading />;
  const { report, blind, context, history } = value;
  const floatAmount = float.trim() === "" ? ZERO : parseMoney(float, ctx.pack.currency.minorUnits);
  const done = () => (router.canGoBack() ? router.back() : router.replace("/register"));

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={shared.title}>{t("shift.title")}</Text>
        <Button label={t("shift.done")} variant="ghost" onPress={done} testID="shift-done" />
      </View>
      <PageScrollView
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {error ? <Text style={shared.error}>{error}</Text> : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}

        {viewing ? (
          <>
            <ReportView report={viewing} context={context} />
            <View style={styles.actions}>
              <Button
                label={t("shift.printZ")}
                variant="secondary"
                onPress={() => print(viewing.shiftId)}
                testID="print-z"
              />
              <Button
                label={t("common.done")}
                onPress={() => {
                  setViewing(null);
                  setMessage(null);
                }}
              />
            </View>
          </>
        ) : report ? (
          <>
            <View style={styles.actions}>
              <Button
                label={t("shift.cashIn")}
                variant="secondary"
                onPress={() => setMoving("in")}
                testID="cash-in"
              />
              <Button
                label={t("shift.cashOut")}
                variant="secondary"
                onPress={() => setMoving("out")}
                testID="cash-out"
              />
              <Button
                label={t("shift.printX")}
                variant="secondary"
                onPress={() => print(report.shiftId)}
              />
              <Button
                label={t("shift.close")}
                variant="danger"
                onPress={() => setClosing(true)}
                testID="close-shift"
              />
            </View>
            <ReportView report={report} context={context} />
          </>
        ) : (
          <View style={styles.card}>
            <Text style={shared.subtitle}>{t("shift.none")}</Text>
            <Field
              label={t("shift.float")}
              value={float}
              onChangeText={setFloat}
              placeholder="0.00"
              keyboardType="decimal-pad"
              testID="opening-float"
            />
            <Button
              label={t("shift.open")}
              disabled={floatAmount === null || floatAmount < 0}
              onPress={() =>
                run(async () => {
                  await openShift(ctx, staff.id, floatAmount ?? ZERO);
                  setFloat("");
                  setMessage(null);
                  await reload();
                })
              }
              testID="open-shift"
            />
          </View>
        )}

        {!viewing && history.some((shift) => shift.status === "closed") ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t("shift.history")}</Text>
            {history
              .filter((shift) => shift.status === "closed")
              .map((shift) => (
                <Tap
                  key={shift.id}
                  accessibilityRole="button"
                  style={styles.historyRow}
                  onPress={() => run(async () => setViewing(await reportFor(ctx, shift.id)))}
                >
                  <Text style={styles.historyText}>
                    {t("shift.historyRow", {
                      number: shift.number,
                      opened: shortTime(shift.opened.at),
                      closed: shift.closed ? shortTime(shift.closed.at) : t("shift.stillOpen"),
                    })}
                  </Text>
                  <Text style={styles.link}>{t("shift.view")}</Text>
                </Tap>
              ))}
          </View>
        ) : null}
      </PageScrollView>

      <CashMovementSheet
        direction={moving}
        onClose={() => setMoving(null)}
        onRecord={(movement) =>
          run(async () => {
            await moveCash(ctx, staff.id, movement);
            setMoving(null);
            await reload();
          })
        }
      />
      <CloseShiftSheet
        report={closing ? report : null}
        blind={blind}
        onClose={() => setClosing(false)}
        onConfirm={(counted) =>
          run(async () => {
            const z = await closeShift(ctx, staff.id, counted);
            setClosing(false);
            setViewing(z);
            await reload();
            // The Z-report prints by itself; a missing or offline printer never blocks closing.
            const queued = await printShiftReport(ctx, printing, z.shiftId).catch(() => 0);
            setMessage(queued > 0 ? t("shift.printed") : null);
          })
        }
      />
    </Screen>
  );
}

/** "2026-10-27T08:00:00+08:00" → "27/10 08:00". */
function shortTime(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}`;
}

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.lg,
    paddingBottom: 0,
  },
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 560, alignSelf: "center" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  card: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.md,
  },
  sectionTitle: { fontSize: font.large, fontWeight: "700", color: c.text },
  historyRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  historyText: { fontSize: font.body, color: c.text },
  link: { fontSize: font.body, color: c.primary, fontWeight: "600" },
  message: {
    color: c.success,
    backgroundColor: c.successSoft,
    padding: space.sm,
    borderRadius: radius.sm,
  },
}));
