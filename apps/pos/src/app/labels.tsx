import type { Product } from "@openkedai/db";
import type { PrinterConfig } from "@openkedai/printer";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { LabelChoice, type LabelMode } from "../labels/LabelChoice";
import { giveBarcodes, NoSegmentError } from "../pos/generated-codes";
import { labelPrinters, printLabels, productsChangedSinceLabels } from "../pos/labels";
import { registerErrorMessage } from "../register/error-message";
import { Stepper } from "../register/Stepper";
import { usePos, useReadyPos } from "../state/pos-provider";
import { Button, Chip, PageScrollView, Screen, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export default function LabelsRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff || !pos.catalog) return <Redirect href="/" />;
  return <Labels />;
}

/**
 * Shelf labels on this device's receipt printer (ADR 0042): one item, a category, or what changed
 * since the last print; copies; the printer. Anyone may print; owners and managers may give the
 * items without a barcode one from this device's segment first.
 */
function Labels() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, staff, catalog, printing, reloadCatalog } = useReadyPos();
  const router = useRouter();
  const params = useLocalSearchParams<{ product?: string }>();
  const fromForm = catalog.products.find((product) => product.id === params.product) ?? null;
  const [mode, setMode] = useState<LabelMode>("item");
  const [itemId, setItemId] = useState<string | null>(fromForm?.id ?? null);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(catalog.categories[0]?.id ?? null);
  const [changed, setChanged] = useState<{ since: string | null; products: Product[] } | null>(
    null,
  );
  const [copies, setCopies] = useState(1);
  const [printers, setPrinters] = useState<PrinterConfig[] | null>(null);
  const [printerId, setPrinterId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = () => (router.canGoBack() ? router.back() : router.replace("/register"));

  const reload = useCallback(async () => {
    const found = await labelPrinters(ctx);
    setPrinters(found);
    setPrinterId((current) =>
      found.some((printer) => printer.id === current) ? current : (found[0]?.id ?? null),
    );
    setChanged(await productsChangedSinceLabels(ctx));
  }, [ctx]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  // From the catalog each time, so a code just given shows on the item.
  const item = catalog.products.find((product) => product.id === itemId) ?? null;
  const chosen: Product[] =
    mode === "item"
      ? item
        ? [item]
        : []
      : mode === "category"
        ? catalog.products.filter((product) => product.categoryId === categoryId)
        : (changed?.products ?? []);
  const withoutCode = chosen.filter((product) => product.barcodes.length === 0);
  const count = chosen.length * copies;

  const attempt = async (action: () => Promise<void>) => {
    try {
      setMessage(null);
      setError(null);
      await action();
    } catch (caught) {
      setError(
        caught instanceof NoSegmentError
          ? t("product.barcode.noSegment")
          : registerErrorMessage(t, caught),
      );
    }
  };

  const print = () =>
    attempt(async () => {
      if (!printerId || chosen.length === 0) return;
      await printLabels(ctx, printing, {
        productIds: chosen.map((product) => product.id),
        copies,
        printerId,
      });
      setMessage(t("labels.queued"));
      setChanged(await productsChangedSinceLabels(ctx));
    });

  const generate = () =>
    attempt(async () => {
      const given = await giveBarcodes(ctx, staff, withoutCode);
      await reloadCatalog();
      setChanged(await productsChangedSinceLabels(ctx));
      setMessage(t("labels.generated", { count: given }));
    });

  return (
    <Screen>
      <View style={styles.header}>
        <Text style={shared.title}>{t("labels.title")}</Text>
        <Button label={t("common.done")} variant="ghost" onPress={done} testID="labels-done" />
      </View>
      <PageScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <LabelChoice
          catalog={catalog}
          mode={mode}
          onMode={(next) => {
            setMode(next);
            setMessage(null);
          }}
          item={item}
          onItem={(product) => setItemId(product?.id ?? null)}
          query={query}
          onQuery={setQuery}
          categoryId={categoryId}
          onCategory={setCategoryId}
          changed={changed}
        />
        {chosen.length === 0 && mode !== "item" ? (
          <Text style={styles.muted}>{t("labels.nothing")}</Text>
        ) : null}
        {withoutCode.length > 0 ? (
          <View style={styles.card}>
            <Text style={styles.body}>{t("labels.noCode", { count: withoutCode.length })}</Text>
            {staff.role !== "cashier" ? (
              <Button
                label={t("labels.generate")}
                variant="secondary"
                onPress={() => void generate()}
                testID="labels-generate"
              />
            ) : null}
          </View>
        ) : null}
        <View style={styles.row}>
          <Text style={shared.label}>{t("labels.copies")}</Text>
          <Stepper value={copies} onChange={setCopies} min={1} max={99} />
        </View>
        <View style={styles.field}>
          <Text style={shared.label}>{t("labels.printer")}</Text>
          {printers && printers.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.body}>{t("labels.noPrinter")}</Text>
              {staff.role !== "cashier" ? (
                <Button
                  label={t("labels.printerSettings")}
                  variant="secondary"
                  onPress={() => router.push("/settings?section=printers")}
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.chips}>
              {(printers ?? []).map((printer) => (
                <Chip
                  key={printer.id}
                  label={printer.name}
                  selected={printer.id === printerId}
                  onPress={() => setPrinterId(printer.id)}
                />
              ))}
            </View>
          )}
        </View>
        {error ? <Text style={shared.error}>{error}</Text> : null}
        {message ? (
          <Text style={styles.message} testID="labels-message">
            {message}
          </Text>
        ) : null}
        <Button
          label={t("labels.print", { count })}
          disabled={count === 0 || !printerId}
          onPress={() => void print()}
          testID="labels-print"
        />
      </PageScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: space.lg,
    paddingBottom: 0,
  },
  page: { padding: space.lg, gap: space.lg, width: "100%", maxWidth: 720, alignSelf: "center" },
  card: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
  },
  body: { fontSize: font.body, color: c.text },
  muted: { fontSize: font.body, color: c.textMuted },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  field: { gap: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  message: { fontSize: font.body, color: c.success, fontWeight: "600" },
}));
