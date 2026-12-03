import {
  formatMoney,
  formatUnitPrice,
  type MeasureUnit,
  type Money,
  NO_EXTRAS,
  type PosExtras,
} from "@openkedai/core";
import { malaysia } from "@openkedai/country-my";
import {
  type Catalog,
  createPrintJobStore,
  type EventStore,
  type Floor,
  findStaffByPin,
  getLocalSetting,
  loadCatalog,
  loadFloor,
  type SqliteDatabase,
  type StaffMember,
  setLocalSetting,
} from "@openkedai/db";
import { openDeviceDatabase } from "@openkedai/db/expo-sqlite";
import {
  createTranslator,
  isLocale,
  type Locale,
  matchLocale,
  type Translate,
} from "@openkedai/i18n";
import { type GuestStatus, HubFollower, SyncEngine, type SyncStatus } from "@openkedai/sync";
import { openDatabaseAsync } from "expo-sqlite";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { browseHubs } from "../discovery/browse";
import { loadPosContext, type PosContext, scopeOf } from "../pos/context";
import { findOwnHub, followsOnNetwork } from "../pos/discovery";
import { type GuestApi, loadGuest } from "../pos/guest";
import {
  changeHubAddress as changeHubAddressService,
  defaultClient,
  type HubConnection,
  hubConnection,
  joinHub as joinHubService,
  moveShopToHub,
  rejoinHub as rejoinHubService,
  setHubLanguage,
} from "../pos/hub";
import { hubHas, watchHubFeatures } from "../pos/hub-features";
import { withShopTenders } from "../pos/payments";
import { createPrintQueue, type Printing } from "../pos/printing";
import { DEFAULT_REGISTER, loadRegisterInfo, type RegisterInfo } from "../pos/register-mode";
import { buildProductIndex } from "../pos/search";
import { setUp } from "../pos/setup";
import { createNativeTransport } from "../printing/transport";
import { isThemeChoice } from "../ui/theme";
import { setThemeChoice } from "../ui/use-theme";
import {
  type PendingTable,
  PosContextValue,
  type PosValue,
  type Status,
  type Storage,
} from "./pos-context";
import { useCustomerDisplay } from "./use-customer-display";
import { usePayments } from "./use-payments";
import { useStock } from "./use-stock";

export { type PendingTable, usePos, useReadyPos } from "./pos-context";

const pack = malaysia;

/** The device's own language setting, until the shop chooses one. */
const LANGUAGE_SETTING = "display.language";
/** Light, Dark or Same as the device (the default), per device. */
const THEME_SETTING = "display.theme";

function systemLocale(): Locale {
  return matchLocale([Intl.DateTimeFormat().resolvedOptions().locale]) ?? "en";
}

export function PosProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [staff, setStaff] = useState<StaffMember | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [floor, setFloor] = useState<Floor | null>(null);
  const [register, setRegister] = useState<RegisterInfo>(DEFAULT_REGISTER);
  // Built once per catalog: thousands of products are searched in memory (ADR 0038).
  const productIndex = useMemo(
    () => (catalog ? buildProductIndex(catalog.products) : null),
    [catalog],
  );
  const [pendingTable, setPendingTable] = useState<PendingTable | null>(null);
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
  const [hub, setHub] = useState<HubConnection | null>(null);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [extras, setExtras] = useState<PosExtras>(NO_EXTRAS);
  const engine = useRef<SyncEngine | null>(null);
  const [guest, setGuest] = useState<GuestStatus | null>(null);
  const guestRef = useRef<{ api: GuestApi; refresh: () => void; status: GuestStatus | null }>(null);
  const printingRef = useRef<Printing | null>(null);
  const follower = useRef<HubFollower<HubConnection> | null>(null);
  const [hubSearching, setHubSearching] = useState(false);
  const extrasRef = useRef<PosExtras>(NO_EXTRAS);
  const [locale, setLocaleState] = useState<Locale>(systemLocale);
  const database = useRef<SqliteDatabase | null>(null);
  const t = useMemo(() => createTranslator(locale), [locale]);
  // Print jobs read the language when they are made, so a switch applies to the next one.
  const currentT = useRef(t);
  currentT.current = t;
  setHubLanguage(locale);
  const refreshGuest = useCallback(() => guestRef.current?.refresh(), []);
  const deviceT = useCallback<Translate>((key, params) => currentT.current(key, params), []);
  const money = useCallback((amount: Money) => formatMoney(amount, pack.currency), []);
  const unitPrice = useCallback(
    (amount: Money, unit: MeasureUnit) => formatUnitPrice(amount, unit, pack.currency),
    [],
  );
  const recovered = useCallback(() => setDataVersion((version) => version + 1), []);
  const { ownTenders, payments } = usePayments(
    status.kind === "ready" ? status.ctx : null,
    hub,
    catalog ?? undefined,
    recovered,
    printingRef,
  );
  const allExtras = useMemo(() => withShopTenders(extras, ownTenders), [extras, ownTenders]);
  // The customer display (ADR 0041): published through the hub, never on a sale's path.
  const display = useCustomerDisplay({
    ctx: status.kind === "ready" ? status.ctx : null,
    hub,
    currentOrderId,
    staff,
    dataVersion,
  });
  const displayRef = useRef(display);
  displayRef.current = display;
  // The stock projection (ADR 0040): caught up after the app opens and after each pull.
  const stock = useStock(status.kind === "ready" ? status.ctx : null, hub);

  /** Starts syncing with the hub in the background; selling never waits on it. */
  const startSync = useCallback(
    async (ctx: PosContext, storage: Storage, connection: HubConnection) => {
      await engine.current?.stop();
      follower.current?.stop();
      // When the hub stops answering, look for it on the network and follow it (M8.5).
      const browse = browseHubs;
      const following =
        browse && followsOnNetwork(connection)
          ? new HubFollower<HubConnection>({
              search: () => findOwnHub(ctx, connection, browse),
              // Found where it was: it's back, so try now rather than wait out the backoff.
              onFound: (found) =>
                found.url === connection.url
                  ? engine.current?.retryNow()
                  : void startSync(ctx, storage, found),
              onSearching: setHubSearching,
            })
          : null;
      follower.current = following;
      const api = defaultClient(connection.url, connection.token);
      // QR orders only from a hub that has them (ADR 0035).
      const qrOrders = hubHas(connection, "qr-orders");
      if (!qrOrders) setGuest(null);
      const refresh = () => {
        const printing = printingRef.current;
        if (!printing || !qrOrders) return;
        void loadGuest(ctx, printing, api).then((status) => {
          if (!status || guestRef.current?.api !== api) return;
          guestRef.current.status = status;
          setGuest(status);
        });
      };
      guestRef.current = { api, refresh, status: null };
      // When the hub's features change (it was updated), start again with them.
      const features = watchHubFeatures(ctx.db, connection, defaultClient, (updated) => {
        if (engine.current === started) void startSync(ctx, storage, updated);
      });
      const started = new SyncEngine({
        db: storage.db,
        // The raw store: the engine's own writes shouldn't wake it again.
        events: storage.events,
        tenantId: ctx.tenantId,
        deviceId: ctx.deviceId,
        api,
        onGuest: refresh,
        onDisplay: () => displayRef.current.wake(),
        onStatus: (next) => {
          setSync(next);
          following?.update(next);
          features(next);
        },
        onChange: (change) => {
          setDataVersion((version) => version + 1);
          if (change.events) ctx.stock.kick();
          // An order accepted on its own may arrive after its notice: print it once it's here.
          if (change.events && guestRef.current?.status?.autoAccept) refresh();
          if (change.catalog) {
            void loadCatalog(ctx.db, scopeOf(ctx)).then(setCatalog);
            void loadFloor(ctx.db, scopeOf(ctx)).then(setFloor);
            void loadRegisterInfo(ctx).then(setRegister);
          }
          if (change.extras)
            void started.extras().then((next) => {
              extrasRef.current = next ?? NO_EXTRAS;
              setExtras(extrasRef.current);
            });
        },
      });
      engine.current = started;
      const cached = await started.extras();
      extrasRef.current = cached ?? NO_EXTRAS;
      setExtras(extrasRef.current);
      setHub(connection);
      started.start();
    },
    [],
  );

  const ready = useCallback(
    async (storage: Storage) => {
      database.current = storage.db;
      const saved = await getLocalSetting(storage.db, LANGUAGE_SETTING);
      if (isLocale(saved)) setLocaleState(saved);
      // Read before the first screen shows (the launch screen waits for this), so no flash.
      const theme = await getLocalSetting(storage.db, THEME_SETTING);
      if (isThemeChoice(theme)) setThemeChoice(theme);
      // Every event this device stores wakes the sync engine (a no-op without a hub).
      const events: EventStore = {
        ...storage.events,
        append: async (batch) => {
          const result = await storage.events.append(batch);
          engine.current?.kick();
          displayRef.current.kick();
          return result;
        },
      };
      const ctx = await loadPosContext(storage.db, events, pack);
      if (!ctx) {
        setStatus({ kind: "setup", storage });
        return;
      }
      setCatalog(await loadCatalog(ctx.db, scopeOf(ctx)));
      setFloor(await loadFloor(ctx.db, scopeOf(ctx)));
      setRegister(await loadRegisterInfo(ctx));
      const transport = await createNativeTransport();
      const queue = createPrintQueue(ctx, transport);
      await createPrintJobStore(ctx.db, scopeOf(ctx)).prune();
      queue.kick(); // finish jobs left from before a restart
      const printing = { queue, t: deviceT, extras: () => extrasRef.current };
      printingRef.current = printing;
      setStatus({ kind: "ready", ctx, printing, sunmi: transport.sunmi, storage });
      const connection = await hubConnection(ctx.db);
      if (connection) await startSync(ctx, storage, connection);
    },
    [deviceT, startSync],
  );

  useEffect(() => {
    // Opened asynchronously so the web build's worker can start before any synchronous query.
    openDatabaseAsync("openkedai.db")
      .then(openDeviceDatabase)
      .then(ready)
      .catch((error: unknown) => setStatus({ kind: "error", message: String(error) }));
    // Back in the foreground: catch up straight away.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") engine.current?.retryNow();
    });
    return () => {
      subscription.remove();
      follower.current?.stop();
      void engine.current?.stop();
    };
  }, [ready]);

  const value = useMemo<PosValue>(() => {
    const ctx = status.kind === "ready" ? status.ctx : null;
    return {
      status,
      t,
      locale,
      setLocale: async (next) => {
        setLocaleState(next);
        if (database.current) await setLocalSetting(database.current, LANGUAGE_SETTING, next);
      },
      setTheme: async (next) => {
        setThemeChoice(next);
        if (database.current) await setLocalSetting(database.current, THEME_SETTING, next);
      },
      money,
      unitPrice,
      staff,
      catalog,
      floor,
      pendingTable,
      setPendingTable,
      currentOrderId,
      setCurrentOrderId,
      login: async (pin) => {
        if (!ctx) return false;
        const member = await findStaffByPin(ctx.db, scopeOf(ctx), pin);
        setStaff(member ?? null);
        return member !== undefined;
      },
      logout: () => {
        setStaff(null);
        setCurrentOrderId(null);
        setPendingTable(null);
      },
      completeSetup: async (input) => {
        if (status.kind !== "setup") return;
        await setUp(status.storage.db, pack, input);
        await ready(status.storage);
      },
      reloadCatalog: async () => {
        // Catalog rows aren't events, so saving one doesn't wake the sync engine by itself.
        engine.current?.kick();
        if (ctx) {
          setCatalog(await loadCatalog(ctx.db, scopeOf(ctx)));
          setFloor(await loadFloor(ctx.db, scopeOf(ctx)));
          setRegister(await loadRegisterInfo(ctx));
        }
      },
      productIndex,
      register,
      hub,
      sync,
      hubSearching,
      dataVersion,
      extras: allExtras,
      payments,
      moveToHub: async (input) => {
        if (status.kind !== "ready") return;
        const connection = await moveShopToHub(status.ctx, input);
        await startSync(status.ctx, status.storage, connection);
      },
      joinHub: async (input) => {
        if (status.kind !== "setup") return;
        await joinHubService(status.storage.db, status.storage.events, input);
        await ready(status.storage);
      },
      changeHubAddress: async (address) => {
        if (status.kind !== "ready" || !hub) return;
        const connection = await changeHubAddressService(status.ctx, hub, address);
        await startSync(status.ctx, status.storage, connection);
      },
      rejoinHub: async (code) => {
        if (status.kind !== "ready" || !hub) return;
        const connection = await rejoinHubService(status.ctx, hub, code);
        await startSync(status.ctx, status.storage, connection);
      },
      guest,
      guestApi: guestRef.current?.api ?? null,
      refreshGuest,
      // Stopped for a version: the hub or this app may have been updated since, so ask again.
      syncNow: () =>
        engine.current?.status().stoppedBy === "version"
          ? engine.current.start()
          : engine.current?.retryNow(),
      pendingCount: async () => (engine.current ? engine.current.pendingCount() : 0),
      stock,
      ...display.controls,
    };
  }, [
    status,
    t,
    locale,
    money,
    unitPrice,
    staff,
    catalog,
    floor,
    register,
    productIndex,
    pendingTable,
    currentOrderId,
    ready,
    hub,
    sync,
    hubSearching,
    dataVersion,
    allExtras,
    payments,
    startSync,
    guest,
    refreshGuest,
    stock,
    display.controls,
  ]);

  return <PosContextValue.Provider value={value}>{children}</PosContextValue.Provider>;
}
