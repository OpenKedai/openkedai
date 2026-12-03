import { STOCK_REASONS, type StockReason } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { adjustStock } from "../pos/stock";
import { useReadyPos } from "../state/pos-provider";
import { Button, Chip, Field, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import { ItemFinder } from "./ItemFinder";
import { readLines, type StockLine, StockLines, withLine } from "./StockLines";
import { stockErrorMessage } from "./stock-error";

/** An adjustment (ADR 0040): items taken off or added, a reason, and a note (needed for Other). */
export function AdjustSheet({
  first,
  onClose,
  onDone,
}: {
  first: Product | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const shared = useShared();
  const { t, ctx, staff, catalog } = useReadyPos();
  const [lines, setLines] = useState<StockLine[]>(first ? withLine([], first) : []);
  const [reason, setReason] = useState<StockReason>("damaged");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => catalog.products.find((p) => p.id === id)?.name ?? id;
  const noteMissing = reason === "other" && note.trim() === "";

  const save = async () => {
    setTried(true);
    const read = readLines(lines, true);
    if (lines.length === 0) return setError(t("stock.error.noLines"));
    if (!read || noteMissing) return setError(null);
    setBusy(true);
    try {
      await adjustStock(ctx, staff.id, {
        lines: read.map(({ productId, amount }) => ({ productId, delta: amount })),
        reason,
        note,
      });
      onDone(
        lines.length === 1
          ? t("stock.adjust.doneOne")
          : t("stock.adjust.done", { count: lines.length }),
      );
    } catch (caught) {
      setError(stockErrorMessage(t, caught, nameOf));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{t("stock.adjust.title")}</Text>
      <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <ItemFinder onItem={(product) => setLines(withLine(lines, product))} onProblem={setError} />
        <StockLines lines={lines} onChange={setLines} signed showErrors={tried} />
        <Text style={shared.label}>{t("stock.adjust.reason")}</Text>
        <View style={styles.chips}>
          {STOCK_REASONS.map((code) => (
            <Chip
              key={code}
              label={t(`stock.reason.${code}`)}
              selected={reason === code}
              onPress={() => setReason(code)}
            />
          ))}
        </View>
        <Field
          label={t("stock.note")}
          value={note}
          onChangeText={setNote}
          error={tried && noteMissing ? t("stock.adjust.noteRequired") : null}
          testID="stock-note"
        />
        {error ? <Text style={shared.error}>{error}</Text> : null}
      </SheetScrollView>
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        <Button
          label={t("stock.adjust.save")}
          onPress={save}
          disabled={busy}
          style={styles.action}
          testID="stock-adjust-save"
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingBottom: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});
