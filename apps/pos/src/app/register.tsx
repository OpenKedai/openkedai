import { extrasForChannel, type Order, type SalesChannel } from "@openkedai/core";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { clock as clockNow } from "../pos/attendance";
import { getOrder, listOpenOrders } from "../pos/orders";
import { registerNotices } from "../pos/register-notices";
import { registerOpening } from "../pos/retail-orders";
import { currentShift, shiftsRequired } from "../pos/shifts";
import { ScanButton } from "../register/CameraScanner";
import { CartPanel } from "../register/CartPanel";
import { CartSheets } from "../register/CartSheets";
import { registerErrorMessage } from "../register/error-message";
import { ItemSheet } from "../register/ItemSheet";
import { noticeRows } from "../register/notice-rows";
import { PhoneCart } from "../register/PhoneCart";
import { CAN_SCAN, ProductSide } from "../register/ProductSide";
import { QuantitySheet } from "../register/QuantitySheet";
import { RegisterHeader } from "../register/RegisterHeader";
import { RetailSheets } from "../register/RetailSheets";
import { StatusStrip } from "../register/StatusStrip";
import { useRegisterKeys } from "../register/use-key-scanner";
import { useKitchenFirst } from "../register/use-kitchen-first";
import { useRegisterAdds } from "../register/use-register-adds";
import { useRetailRegister } from "../register/use-retail-register";
import { useStockWarning } from "../register/use-stock-warning";
import { usePos, useReadyPos } from "../state/pos-provider";
import { useClock, useStaff } from "../state/use-clock";
import { useRegisterStatus } from "../state/use-register-status";
import { Screen, useShared } from "../ui/components";
import { FadeIn } from "../ui/motion";
import { Text } from "../ui/text";
import { space, WIDE_BREAKPOINT } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export default function RegisterRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff || !pos.catalog) return <Redirect href="/" />;
  return <Register />;
}

function Register() {
  const styles = useStyles();
  const shared = useShared();
  const {
    t,
    ctx,
    staff,
    catalog,
    currentOrderId,
    setCurrentOrderId,
    printing,
    extras,
    dataVersion,
    floor,
    pendingTable,
    setPendingTable,
    sync,
    guest,
    register,
    productIndex,
    stock,
  } = useReadyPos();
  // The retail register (ADR 0038): orders on `retail`, no table, floor plan or QR orders.
  const retail = register.mode === "retail";
  const router = useRouter();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  // The home indicator's (navigation bar's) height: what reaches the bottom edge makes room for it.
  const { bottom } = useSafeAreaInsets();
  const [channel, setChannel] = useState<SalesChannel>("dine_in");
  const [table, setTable] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [openCount, setOpenCount] = useState(0);
  const [lineId, setLineId] = useState<string | null>(null);
  const [discounting, setDiscounting] = useState(false);
  const [acting, setActing] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** No shift is open and this device needs one to take payments. */
  const [needsShift, setNeedsShift] = useState(false);
  /** The restaurant register's search bar is open (the retail register's always is). */
  const [searchOpen, setSearchOpen] = useState(false);
  /** A new item with a code no item had, from a scan's notice. */
  const [newItemCode, setNewItemCode] = useState<string | null>(null);
  /** The Qty pad is open. */
  const [qtyOpen, setQtyOpen] = useState(false);
  const clock = useClock();
  const { members, names } = useStaff();
  const { kitchenCount, printerProblem } = useRegisterStatus(order);
  // The out-of-stock notice (ADR 0040): after an add, never in its way.
  const stockWarning = useStockWarning(ctx, catalog.products, stock.shown);

  const fail = useCallback((caught: unknown) => setError(registerErrorMessage(t, caught)), [t]);
  const run = useCallback(
    async (action: () => Promise<void>) => {
      try {
        await action();
        setError(null);
      } catch (caught) {
        fail(caught);
      }
    },
    [fail],
  );

  // Reload when coming back from checkout, open orders, tables or settings, and when other
  // devices' changes arrive (dataVersion).
  useFocusEffect(
    // biome-ignore lint/correctness/useExhaustiveDependencies: dataVersion is the reload signal
    useCallback(() => {
      void run(async () => {
        const current = currentOrderId ? await getOrder(ctx, currentOrderId) : null;
        setOrder(current?.status === "open" ? current : null);
        if (current && current.status !== "open") setCurrentOrderId(null);
        setOpenCount((await listOpenOrders(ctx)).length);
        setNeedsShift((await shiftsRequired(ctx)) && !(await currentShift(ctx)));
      });
    }, [ctx, currentOrderId, run, setCurrentOrderId, dataVersion]),
  );

  const { detailing, setDetailing, sendKitchen, kitchenFirst, fieldsClosed, fieldsDone } =
    useKitchenFirst({
      ctx,
      printing,
      staffId: staff.id,
      order,
      setOrder,
      extras,
      kitchenCount,
      fail,
    });

  const opening = registerOpening({ retail, pendingTable, channel, table });

  const added = (next: Order, opened: boolean) => {
    if (opened) {
      setCurrentOrderId(next.id);
      setPendingTable(null);
      setOpenCount((count) => count + 1);
    }
    setOrder(next);
    setError(null);
    stockWarning.check(order, next);
  };

  const adds = useRegisterAdds({
    ctx,
    staffId: staff.id,
    order,
    opening,
    catalog,
    retail,
    added,
    run,
  });

  // Search, scans and prices at the till (ADR 0038). `search.receiveScan(code)` is where any
  // scanner's code comes in: the camera, the search's Send key, and keyboard scanners (Part 3).
  const search = useRetailRegister({
    ctx,
    staffId: staff.id,
    catalog,
    index: productIndex,
    order,
    opening,
    retail,
    scaleRules: register.scaleRules,
    stockShown: stock.shown,
    onAdded: added,
    onChoose: adds.choose,
    // A receipt's code (ADR 0042): its sale's receipt, on the part it names.
    onReceipt: ({ order: sale, partId }) =>
      router.push(partId ? `/receipt/${sale.id}?part=${partId}` : `/receipt/${sale.id}`),
    onError: fail,
  });

  // Keyboard scanners (M15 Part 3), paused while a sheet is open over the register.
  useRegisterKeys({
    active:
      !adds.picking &&
      !qtyOpen &&
      !search.priceFor &&
      !search.weighFor &&
      !search.variantFor &&
      !newItemCode &&
      !lineId &&
      !discounting &&
      !acting &&
      !detailing,
    onScan: search.receiveScan,
    onTyped: (text) => {
      if (!retail) setSearchOpen(true);
      search.setQuery((query) => query + text);
    },
  });

  const clear = ({ keepCart = false } = {}) => {
    setCurrentOrderId(null);
    setPendingTable(null);
    setOrder(null);
    setTable("");
    if (!keepCart) setCartOpen(false);
  };

  const orderFields = extrasForChannel(extras, order?.channel ?? channel).orderFields;
  const seats = floor?.tables.find((entry) => entry.id === order?.tableId)?.seats ?? 8;
  const cart = (
    <CartPanel
      bottomInset={bottom}
      order={order}
      names={names}
      onLine={setLineId}
      onDiscount={() => setDiscounting(true)}
      onActions={() => setActing(true)}
      onHold={() =>
        kitchenFirst(async () => {
          if (order) await sendKitchen(order.id);
          clear();
        })
      }
      onCharge={() =>
        kitchenFirst(async () => {
          setCartOpen(false);
          if (!order) return;
          await sendKitchen(order.id);
          router.push(`/checkout/${order.id}`);
        })
      }
      kitchenCount={kitchenCount}
      onSendToKitchen={() => order && kitchenFirst(() => sendKitchen(order.id))}
      {...(orderFields.length > 0 && { onDetails: () => setDetailing(true) })}
    />
  );

  const cartSheets = (
    <CartSheets
      order={order}
      setOrder={setOrder}
      lineId={lineId}
      setLineId={setLineId}
      seats={seats}
      members={members}
      detailing={detailing}
      orderFields={orderFields}
      onFieldsClose={fieldsClosed}
      onFieldsDone={fieldsDone}
      discounting={discounting}
      setDiscounting={setDiscounting}
      acting={acting}
      setActing={setActing}
      cartOpen={cartOpen}
      setCartOpen={setCartOpen}
      onOpenOrder={(next) => {
        setCurrentOrderId(next.id);
        setOrder(next);
      }}
      clear={clear}
      clearError={() => setError(null)}
      run={run}
      fail={fail}
    />
  );

  const notices = noticeRows(
    registerNotices({
      sync,
      printerProblem,
      qrWaiting: guest?.available && !retail ? guest.waiting.length : null,
      clockInNeeded: clock.required && !clock.session,
      needsShift,
    }),
    {
      t,
      router,
      onClockIn: () =>
        void run(async () => {
          await clockNow(ctx, staff.id, staff.id, "in");
          await clock.reload();
        }),
    },
  );

  return (
    <Screen>
      <RegisterHeader
        order={order}
        wide={wide}
        channel={channel}
        onChannel={setChannel}
        table={table}
        onTable={setTable}
        openCount={openCount}
        needsShift={needsShift}
        clock={clock}
        onNewOrder={clear}
        retail={retail}
        leading={
          retail && CAN_SCAN ? (
            <ScanButton
              scanning={search.scanning}
              onScanning={search.setScanning}
              small={!wide}
              onDenied={() => setError(t("register.cameraDenied"))}
            />
          ) : null
        }
      />
      {error ? (
        <FadeIn rise={-6}>
          <Text style={[shared.error, styles.errorBar]}>{error}</Text>
        </FadeIn>
      ) : null}
      <StatusStrip notices={notices} />

      <View style={styles.body}>
        <ProductSide
          catalog={catalog}
          retail={retail}
          search={search}
          searchOpen={searchOpen}
          onSearchOpen={setSearchOpen}
          onPick={search.pick}
          onAddItem={setNewItemCode}
          onQty={() => setQtyOpen(true)}
          stockWarning={stockWarning}
          bottomInset={wide ? bottom : 0}
        />
        {wide ? <View style={styles.cartColumn}>{cart}</View> : null}
      </View>

      <PhoneCart
        wide={wide}
        order={order}
        open={cartOpen}
        onOpen={() => setCartOpen(true)}
        onClose={() => setCartOpen(false)}
        bottomInset={bottom}
        cart={cart}
        sheets={cartSheets}
      />

      <ItemSheet
        product={adds.picking}
        catalog={catalog}
        weighed={adds.weighed}
        initialQuantity={adds.pickQuantity}
        onClose={adds.closeItem}
        onAdd={adds.add}
      />
      <QuantitySheet
        visible={qtyOpen}
        onClose={() => setQtyOpen(false)}
        onSet={(quantity) => {
          setQtyOpen(false);
          search.setPad(quantity);
        }}
      />
      <RetailSheets
        search={search}
        order={order}
        opening={opening}
        newItemCode={newItemCode}
        onNewItemDone={() => setNewItemCode(null)}
        onAdd={adds.add}
        onAdded={added}
        onWeighed={(product, weight) => {
          search.askWeight(null);
          adds.addWeighed(product, weight);
        }}
        run={run}
      />
      {cartOpen ? null : cartSheets}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  errorBar: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    backgroundColor: c.dangerSoft,
  },
  body: { flex: 1, flexDirection: "row" },
  cartColumn: { width: 380, borderLeftWidth: 1, borderLeftColor: c.border },
}));
