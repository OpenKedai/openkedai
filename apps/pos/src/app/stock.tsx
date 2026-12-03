import type { Product } from "@openkedai/db";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  mayManageStockAs,
  onHandOf,
  type StockFilter,
  type StockView,
  setStockCount,
  stockList,
} from "../pos/stock";
import { currentStockTake, stockTakeLines } from "../pos/stock-take";
import { usePos, useReadyPos } from "../state/pos-provider";
import { AdjustSheet } from "../stock/AdjustSheet";
import { CountSheet } from "../stock/CountSheet";
import { ProductStock } from "../stock/ProductStock";
import { ReceiveSheet } from "../stock/ReceiveSheet";
import { StockList } from "../stock/StockList";
import { finishedTake } from "../stock/StockTake";
import { stockErrorMessage } from "../stock/stock-error";
import { Button, Screen, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space, WIDE_BREAKPOINT } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export default function StockRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff || !pos.catalog) return <Redirect href="/" />;
  if (!pos.stock.shown) return <Redirect href="/register" />;
  return <Stock />;
}

type Open = { kind: "receive" | "adjust" | "count"; product: Product | null } | null;

/**
 * Stock on the till (ADR 0040), for the staff the outlet's `stockRole` allows: tracked items with
 * on hand, filtered and searched; an item's history; receiving, adjusting, counting one item, and
 * the way into a stock take. Tablet: the list and the item side by side; phone: one column.
 */
function Stock() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, staff, catalog, productIndex, register, stock, dataVersion } = useReadyPos();
  const router = useRouter();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  const { bottom } = useSafeAreaInsets();
  const [filter, setFilter] = useState<StockFilter>("all");
  const [query, setQuery] = useState("");
  const [views, setViews] = useState<StockView[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [take, setTake] = useState<number | null>(null);
  const allowed = mayManageStockAs({ stockRole: register.stockRole }, staff);
  const parents = useMemo(() => new Set(productIndex?.variants.keys() ?? []), [productIndex]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: version and dataVersion reload it
  useEffect(() => {
    let current = true;
    void stockList(ctx, catalog.products, parents, filter, query).then((found) => {
      if (current) setViews(found);
    });
    return () => {
      current = false;
    };
  }, [ctx, catalog, parents, filter, query, stock.version, dataVersion]);

  useFocusEffect(
    useCallback(() => {
      // Back from a finished stock take: how many counts it saved.
      const counted = finishedTake.lines;
      finishedTake.lines = null;
      if (counted !== null) {
        setMessage(
          counted === 1 ? t("stock.take.doneOne") : t("stock.take.done", { count: counted }),
        );
      }
      void (async () => {
        const current = await currentStockTake(ctx);
        setTake(current ? (await stockTakeLines(ctx, catalog.products)).length : null);
      })();
    }, [ctx, catalog, t]),
  );

  // The selected item, with its level as now listed (or read, when a filter hides it).
  const [selected, setSelected] = useState<StockView | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version reloads it
  useEffect(() => {
    const product = catalog.products.find((p) => p.id === selectedId);
    if (!product) return setSelected(null);
    const listed = views?.find((view) => view.product.id === selectedId);
    if (listed) return setSelected(listed);
    void onHandOf(ctx, [product.id]).then((levels) =>
      setSelected({ product, onHand: levels.get(product.id) ?? 0, state: "ok" }),
    );
  }, [ctx, catalog, selectedId, views, stock.version]);

  if (!allowed) {
    return (
      <Screen>
        <View style={styles.denied}>
          <Text style={shared.title}>{t("stock.title")}</Text>
          <Text style={shared.subtitle}>
            {t(
              register.stockRole === "owner"
                ? "stock.notAllowed.owner"
                : "stock.notAllowed.manager",
            )}
          </Text>
          <Button label={t("settings.back")} variant="secondary" onPress={() => router.back()} />
        </View>
      </Screen>
    );
  }

  const done = (text: string) => {
    setOpen(null);
    setMessage(text);
  };
  const nameOf = (id: string) => catalog.products.find((p) => p.id === id)?.name ?? id;

  const header = (
    <View style={styles.top}>
      <View style={styles.titleRow}>
        <Text style={shared.title}>{t("stock.title")}</Text>
        <Button label={t("settings.back")} variant="ghost" onPress={() => router.back()} />
      </View>
      <Text style={shared.subtitle}>{t("stock.intro")}</Text>
      {stock.status.rebuilding && stock.status.behind ? (
        <Text style={styles.banner} testID="stock-rebuilding">
          {t("stock.rebuilding", { count: stock.status.processed })}
        </Text>
      ) : null}
      {message ? (
        <Text style={styles.done} testID="stock-message">
          {message}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={t("stock.receive")}
          onPress={() => setOpen({ kind: "receive", product: null })}
          size="small"
          testID="stock-receive"
        />
        <Button
          label={t("stock.adjust")}
          variant="secondary"
          onPress={() => setOpen({ kind: "adjust", product: null })}
          size="small"
          testID="stock-adjust"
        />
        <Button
          label={take !== null ? t("stock.take.continue", { count: take }) : t("stock.take")}
          variant="secondary"
          onPress={() => router.push("/stock-take")}
          size="small"
          testID="stock-take"
        />
      </View>
    </View>
  );

  const detail = selected ? (
    <ProductStock
      view={selected}
      onCount={() => setOpen({ kind: "count", product: selected.product })}
      onAdjust={() => setOpen({ kind: "adjust", product: selected.product })}
      onReceive={() => setOpen({ kind: "receive", product: selected.product })}
    />
  ) : null;

  return (
    <Screen>
      <View style={styles.body}>
        <View style={styles.listColumn}>
          <StockList
            views={views}
            filter={filter}
            onFilter={setFilter}
            query={query}
            onQuery={setQuery}
            selectedId={selectedId}
            onSelect={(view) => setSelectedId(view.product.id)}
            header={header}
            bottomInset={bottom}
          />
        </View>
        {wide ? (
          <ScrollView
            style={styles.detailColumn}
            contentContainerStyle={[styles.detail, { paddingBottom: space.lg + bottom }]}
          >
            {detail ?? <Text style={shared.subtitle}>{t("stock.choose")}</Text>}
          </ScrollView>
        ) : null}
      </View>
      {!wide && selected && !open ? (
        <Sheet visible onClose={() => setSelectedId(null)}>
          <SheetScrollView>{detail}</SheetScrollView>
          <Button
            label={t("common.close")}
            variant="ghost"
            onPress={() => setSelectedId(null)}
            testID="product-stock-close"
          />
        </Sheet>
      ) : null}
      {open?.kind === "receive" ? (
        <ReceiveSheet first={open.product} onClose={() => setOpen(null)} onDone={done} />
      ) : null}
      {open?.kind === "adjust" ? (
        <AdjustSheet first={open.product} onClose={() => setOpen(null)} onDone={done} />
      ) : null}
      {open?.kind === "count" && open.product ? (
        <CountSheet
          product={open.product}
          title={t("stock.count.title", { name: open.product.name })}
          initial={null}
          expected={selected?.onHand ?? null}
          saveLabel={t("stock.count.save")}
          onClose={() => setOpen(null)}
          onSave={async (counted) => {
            const product = open.product as Product;
            try {
              await setStockCount(ctx, staff.id, product.id, counted, "device");
              done(t("stock.take.doneOne"));
            } catch (caught) {
              throw new Error(stockErrorMessage(t, caught, nameOf));
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  denied: { padding: space.lg, gap: space.md, maxWidth: 560, width: "100%", alignSelf: "center" },
  body: { flex: 1, flexDirection: "row" },
  listColumn: { flex: 1 },
  detailColumn: {
    flexGrow: 0,
    flexShrink: 0,
    width: 420,
    borderLeftWidth: 1,
    borderLeftColor: c.border,
  },
  detail: { padding: space.lg },
  top: { gap: space.sm },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  banner: {
    fontSize: font.body,
    color: c.text,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: c.primarySoft,
  },
  done: {
    fontSize: font.body,
    color: c.success,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: c.successSoft,
  },
}));
