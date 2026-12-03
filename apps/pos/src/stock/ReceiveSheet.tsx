import type { Product } from "@openkedai/db";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { receiveStock } from "../pos/stock";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import { ItemFinder } from "./ItemFinder";
import { readLines, type StockLine, StockLines, withLine } from "./StockLines";
import { stockErrorMessage } from "./stock-error";

/**
 * Receiving goods (ADR 0040): items scanned or searched, a quantity each in the item's unit, the
 * supplier, their invoice or delivery order number, a note. No cost on a till: costs stay on the
 * hub (the back office).
 */
export function ReceiveSheet({
  first,
  onClose,
  onDone,
}: {
  /** An item to start with (from its history), or null. */
  first: Product | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const shared = useShared();
  const { t, ctx, staff, catalog } = useReadyPos();
  const [lines, setLines] = useState<StockLine[]>(first ? withLine([], first) : []);
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => catalog.products.find((p) => p.id === id)?.name ?? id;

  const save = async () => {
    setTried(true);
    const read = readLines(lines, false);
    if (lines.length === 0) return setError(t("stock.error.noLines"));
    if (!read) return setError(null);
    setBusy(true);
    try {
      await receiveStock(ctx, staff.id, {
        lines: read.map(({ productId, amount }) => ({ productId, quantity: amount })),
        supplier,
        reference,
        note,
      });
      onDone(
        lines.length === 1
          ? t("stock.receive.doneOne")
          : t("stock.receive.done", { count: lines.length }),
      );
    } catch (caught) {
      setError(stockErrorMessage(t, caught, nameOf));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{t("stock.receive.title")}</Text>
      <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <ItemFinder onItem={(product) => setLines(withLine(lines, product))} onProblem={setError} />
        <StockLines lines={lines} onChange={setLines} signed={false} showErrors={tried} />
        <Field
          label={t("stock.supplier")}
          value={supplier}
          onChangeText={setSupplier}
          testID="stock-supplier"
        />
        <Field
          label={t("stock.reference")}
          value={reference}
          onChangeText={setReference}
          autoCapitalize="characters"
          testID="stock-reference"
        />
        <Field label={t("stock.note")} value={note} onChangeText={setNote} testID="stock-note" />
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
          label={t("stock.receive.save")}
          onPress={save}
          disabled={busy}
          style={styles.action}
          testID="stock-receive-save"
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingBottom: space.md },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});
