import type { Money } from "@openkedai/core";
import type { SittingCode } from "@openkedai/sync";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { printTableCode, tableTaken } from "../pos/guest";
import { minutesSince } from "../pos/tables";
import { useReadyPos } from "../state/pos-provider";
import { Button, Chip, Sheet, SheetScrollView, useShared } from "../ui/components";
import { QrCode } from "../ui/QrCode";
import { Text } from "../ui/text";
import { space } from "../ui/theme";

type Taken = { tableId: string; name: string; orders: { total: Money; since: string }[] };

/**
 * Prints a QR slip for the party being seated at a table (ADR 0028). At a table with an order
 * still open, it first asks whether these are the same guests or new ones. Without a receipt
 * printer the code shows here for the guests to scan.
 */
export function TableCodeSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const shared = useShared();
  const { t, ctx, printing, staff, floor, guestApi, money } = useReadyPos();
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [result, setResult] = useState<{ code: SittingCode; printed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!visible) return null;
  const close = () => {
    setResult(null);
    setTaken(null);
    setError(null);
    onClose();
  };
  /** Runs one step against the hub, showing what went wrong. */
  const step = async (work: () => Promise<void>) => {
    if (!guestApi || busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  const print = async (tableId: string, newGuests = false) => {
    if (!guestApi) return;
    setResult(await printTableCode(ctx, printing, guestApi, tableId, staff.id, { newGuests }));
    setTaken(null);
  };

  return (
    <Sheet visible onClose={close}>
      <Text style={shared.title}>{t("qr.printCode")}</Text>
      {result ? (
        result.printed > 0 ? (
          <Text style={shared.subtitle}>
            {t("qr.codePrinted", { table: result.code.tableName })}
          </Text>
        ) : (
          <View style={styles.onScreen}>
            <Text style={shared.subtitle}>
              {t("qr.codeOnScreen", { table: result.code.tableName })}
            </Text>
            <QrCode value={result.code.url} size={260} testID="qr-table-code" />
          </View>
        )
      ) : taken ? (
        <View style={styles.question}>
          {taken.orders.length === 1 && taken.orders[0] ? (
            <Text style={shared.subtitle}>
              {t("qr.tableTaken", {
                table: taken.name,
                total: money(taken.orders[0].total),
                minutes: minutesSince(ctx, taken.orders[0].since),
              })}
            </Text>
          ) : (
            // Two groups already share the table: each order on its own line, oldest first.
            <>
              <Text style={shared.subtitle}>
                {t("qr.tableTakenMany", { table: taken.name, count: taken.orders.length })}
              </Text>
              {taken.orders.map((order) => (
                <Text key={order.since} style={shared.subtitle} testID="qr-open-order">
                  {t("qr.openOrderLine", {
                    total: money(order.total),
                    minutes: minutesSince(ctx, order.since),
                  })}
                </Text>
              ))}
              <Text style={shared.subtitle}>{t("qr.sameAsLatest")}</Text>
            </>
          )}
          <Text style={shared.muted}>{t("qr.newGuestsNote")}</Text>
          <View style={styles.choices}>
            <Button
              label={t("qr.sameGuests")}
              variant="secondary"
              disabled={busy}
              onPress={() => step(() => print(taken.tableId))}
              testID="qr-same-guests"
              style={styles.choice}
            />
            <Button
              label={t("qr.newGuests")}
              disabled={busy}
              onPress={() => step(() => print(taken.tableId, true))}
              testID="qr-new-guests"
              style={styles.choice}
            />
          </View>
        </View>
      ) : (
        <>
          <Text style={shared.subtitle}>{t("qr.chooseTable")}</Text>
          <SheetScrollView contentContainerStyle={styles.tables}>
            {(floor?.tables ?? []).map((table) => (
              <Chip
                key={table.id}
                label={table.name}
                onPress={() =>
                  step(async () => {
                    const orders = await tableTaken(ctx, table.id);
                    if (orders.length > 0)
                      setTaken({ tableId: table.id, name: table.name, orders });
                    else await print(table.id);
                  })
                }
              />
            ))}
          </SheetScrollView>
        </>
      )}
      {error ? <Text style={shared.error}>{error}</Text> : null}
      <Button label={t("common.done")} variant="secondary" onPress={close} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tables: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingVertical: space.md },
  onScreen: { alignItems: "center", gap: space.md, paddingVertical: space.md },
  question: { gap: space.sm, paddingVertical: space.md },
  // Two equal buttons, as in the other sheets (they were each as wide as their label).
  choices: { flexDirection: "row", flexWrap: "wrap", gap: space.md, paddingTop: space.sm },
  choice: { flexGrow: 1, flexBasis: 140 },
});
