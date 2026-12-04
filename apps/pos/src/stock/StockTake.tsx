import { formatStock } from "@openkedai/core";
import { INTL_TAGS } from "@openkedai/i18n";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { searchProducts } from "../pos/search";
import { discardStockTake, finishStockTake, syncWarning } from "../pos/stock-take";
import { CameraScanner, ScanButton } from "../register/CameraScanner";
import { CAN_SCAN } from "../register/ProductSide";
import { SearchBar } from "../register/SearchBar";
import { useRegisterKeys } from "../register/use-key-scanner";
import { VariantSheet } from "../register/VariantSheet";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, space, WIDE_BREAKPOINT } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { CountSheet } from "./CountSheet";
import { stockErrorMessage } from "./stock-error";
import { TakeLineRow } from "./TakeLineRow";
import { useStockTake } from "./use-stock-take";

/** A finished take's count of lines, for the Stock screen to say once it's back in front. */
export const finishedTake: { lines: number | null } = { lines: null };

/**
 * A stock take on the till (ADR 0040): scan with the camera or a keyboard scanner, or search
 * and tap; each scan counts one more (a weight label its weight; items sold by weight ask). The
 * list shows counted, expected and the difference; Finish saves them as counts with a note.
 * Warns when this till hasn't synced lately: sales on other tills may be counted twice.
 */
export function StockTake() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, staff, catalog, productIndex, hub, locale } = useReadyPos();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const wide = width >= WIDE_BREAKPOINT;
  const { bottom } = useSafeAreaInsets();
  const [problem, setProblem] = useState<string | null>(null);
  const take = useStockTake(setProblem);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [scanning, setScanning] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [busy, setBusy] = useState(false);
  const results =
    productIndex && query.trim() !== "" ? searchProducts(productIndex, query).slice(0, 6) : [];
  const count = take.lines?.length ?? 0;
  const nameOf = (id: string) => catalog.products.find((p) => p.id === id)?.name ?? id;

  useRegisterKeys({
    active: !take.asking && !take.variantFor,
    onScan: take.scan,
    onTyped: (text) => setQuery((current) => current + text),
  });

  const warn = syncWarning(take.lastSync, hub !== null, ctx.now());
  const time = (iso: string) =>
    new Date(iso).toLocaleString(INTL_TAGS[locale], { dateStyle: "medium", timeStyle: "short" });

  const finish = async () => {
    setBusy(true);
    try {
      const done = await finishStockTake(ctx, staff.id, catalog.products, note);
      // Back to the Stock screen it was opened from, which says how many counts were saved.
      finishedTake.lines = done.lines;
      router.back();
    } catch (caught) {
      setProblem(stockErrorMessage(t, caught, nameOf));
    } finally {
      setBusy(false);
    }
  };

  const top = (
    <View style={styles.top}>
      <View style={styles.titleRow}>
        <Text style={shared.title}>{t("stock.take.title")}</Text>
        <Button label={t("settings.back")} variant="ghost" onPress={() => router.back()} />
      </View>
      {warn ? (
        <Text style={styles.warn} testID="stock-take-sync">
          {take.lastSync
            ? t("stock.take.notSynced", { time: time(take.lastSync) })
            : t("stock.take.neverSynced")}
        </Text>
      ) : null}
      <Text style={shared.subtitle}>{t("stock.take.intro")}</Text>
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <SearchBar
            query={query}
            onQuery={setQuery}
            onSubmit={() => {
              void take.scan(query.trim());
              setQuery("");
            }}
            placeholder={t("stock.lines.find")}
            testID="stock-take-search"
          />
        </View>
        {CAN_SCAN && wide ? (
          <ScanButton
            scanning={scanning}
            onScanning={setScanning}
            small={false}
            onDenied={() => setProblem(t("register.cameraDenied"))}
          />
        ) : null}
      </View>
      {CAN_SCAN && scanning ? (
        <CameraScanner onCode={take.cameraCode} height={Math.round(height / 4)} />
      ) : null}
      {results.map((product) => (
        <Tap
          key={product.id}
          accessibilityRole="button"
          onPress={() => {
            take.tapped(product);
            setQuery("");
          }}
          style={styles.result}
          testID={`stock-take-result-${product.name}`}
        >
          <Text style={styles.resultName}>{product.name}</Text>
        </Tap>
      ))}
      {problem ? <Text style={shared.error}>{problem}</Text> : null}
      {take.last ? (
        <Text style={styles.last} testID="stock-take-last">
          {t("stock.take.added", {
            name: take.last.product.name,
            counted: formatStock(take.last.counted, take.last.product.unit),
          })}
        </Text>
      ) : null}
    </View>
  );

  const foot = (
    <View style={styles.foot}>
      <Field label={t("stock.note")} value={note} onChangeText={setNote} testID="stock-take-note" />
      <Button
        label={count === 1 ? t("stock.take.finishOne") : t("stock.take.finish", { count })}
        onPress={finish}
        disabled={busy || count === 0}
        testID="stock-take-finish"
      />
      {discarding ? (
        <View style={styles.discard}>
          <Text style={shared.subtitle}>{t("stock.take.discardConfirm")}</Text>
          <View style={styles.row}>
            <Button
              label={t("common.cancel")}
              variant="secondary"
              onPress={() => setDiscarding(false)}
              style={styles.flex}
            />
            <Button
              label={t("stock.take.discard")}
              variant="danger"
              onPress={async () => {
                await discardStockTake(ctx);
                router.back();
              }}
              style={styles.flex}
              testID="stock-take-discard-confirm"
            />
          </View>
        </View>
      ) : (
        <Button
          label={t("stock.take.discard")}
          variant="dangerGhost"
          onPress={() => setDiscarding(true)}
          disabled={count === 0}
          testID="stock-take-discard"
        />
      )}
    </View>
  );

  return (
    <>
      <FlatList
        data={take.lines ?? []}
        keyExtractor={(line) => line.product.id}
        keyboardShouldPersistTaps="handled"
        // iOS: let the list scroll its last lines and Finish above the keyboard.
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[styles.page, { paddingBottom: space.lg + bottom }]}
        ListHeaderComponent={top}
        ListEmptyComponent={
          take.lines ? <Text style={shared.subtitle}>{t("stock.take.empty")}</Text> : undefined
        }
        ListFooterComponent={foot}
        renderItem={({ item }) => (
          <TakeLineRow
            line={item}
            onPress={() => take.ask(item.product)}
            onRemove={() => void take.remove(item.product)}
          />
        )}
      />
      {CAN_SCAN && !wide ? (
        // On a phone the camera is at the thumb.
        <View style={[styles.thumb, { paddingBottom: space.md + bottom }]}>
          <ScanButton
            scanning={scanning}
            onScanning={setScanning}
            small={false}
            onDenied={() => setProblem(t("register.cameraDenied"))}
          />
        </View>
      ) : null}
      <CountSheet
        key={take.asking?.id ?? "none"}
        product={take.asking}
        title={take.asking ? t("stock.take.countOf", { name: take.asking.name }) : ""}
        initial={take.lines?.find((line) => line.product.id === take.asking?.id)?.counted ?? null}
        expected={null}
        saveLabel={t("stock.take.setCount")}
        onClose={() => take.ask(null)}
        onSave={async (counted) => {
          if (take.asking) await take.setCount(take.asking, counted);
        }}
      />
      <VariantSheet
        parent={take.variantFor}
        onClose={() => take.chooseVariant(null)}
        onPick={(variant) => {
          take.chooseVariant(null);
          take.tapped(variant);
        }}
      />
    </>
  );
}

const useStyles = makeStyles((c) => ({
  page: { padding: space.lg, gap: space.sm, width: "100%", maxWidth: 760, alignSelf: "center" },
  top: { gap: space.sm, marginBottom: space.sm },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  warn: {
    fontSize: font.body,
    color: c.text,
    padding: space.md,
    borderRadius: 10,
    backgroundColor: c.primarySoft,
  },
  searchRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  // The search bar brings its own side padding for the register: take it back here.
  search: { flex: 1, marginHorizontal: -space.md, marginTop: -space.sm },
  result: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  resultName: { fontSize: font.body, color: c.text },
  last: { fontSize: font.body, fontWeight: "600", color: c.success },
  foot: { gap: space.md, marginTop: space.lg },
  discard: { gap: space.sm },
  row: { flexDirection: "row", gap: space.md },
  flex: { flex: 1 },
  thumb: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopColor: c.border,
    backgroundColor: c.surface,
  },
}));
