import type { MeasureUnit, Money, PosExtras } from "@openkedai/core";
import type { Catalog, EventStore, Floor, SqliteDatabase, StaffMember } from "@openkedai/db";
import type { Locale, Translate } from "@openkedai/i18n";
import type { GuestStatus, SyncStatus } from "@openkedai/sync";
import { createContext, useContext } from "react";
import type { PosContext } from "../pos/context";
import type { GuestApi } from "../pos/guest";
import type { HubConnection } from "../pos/hub";
import type { PaymentDriver } from "../pos/payments";
import type { Printing } from "../pos/printing";
import type { RegisterInfo } from "../pos/register-mode";
import type { ProductIndex } from "../pos/search";
import type { SetupInput } from "../pos/setup";
import type { ThemeChoice } from "../ui/theme";
import type { DisplayControls } from "./use-customer-display";
import type { StockInfo } from "./use-stock";

/**
 * What the POS provider (`pos-provider.tsx`) gives every screen, and the hooks that read it.
 * Screens import them from `pos-provider`, which re-exports them.
 */

export type Storage = { db: SqliteDatabase; events: EventStore };

export type Status =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "setup"; storage: Storage }
  | { kind: "ready"; ctx: PosContext; printing: Printing; sunmi: boolean; storage: Storage };

export type PendingTable = { tableId: string; name: string };

export type PosValue = {
  status: Status;
  t: Translate;
  /** This device's screen language (ADR 0021). */
  locale: Locale;
  /** Switches the screens' language at once and remembers it on this device. */
  setLocale: (locale: Locale) => Promise<void>;
  /** Switches the screens' theme at once and remembers it on this device, like the language. */
  setTheme: (choice: ThemeChoice) => Promise<void>;
  money: (amount: Money) => string;
  /** "RM12.90/kg": a price per unit of an item sold by weight or length (ADR 0039). */
  unitPrice: (amount: Money, unit: MeasureUnit) => string;
  staff: StaffMember | null;
  login: (pin: string) => Promise<boolean>;
  logout: () => void;
  completeSetup: (input: SetupInput) => Promise<void>;
  catalog: Catalog | null;
  /** Reloads the menu after a change here, and sends the change to the hub, if any. */
  reloadCatalog: () => Promise<void>;
  /** The catalog's code and name index for search and scans (ADR 0038); built with the catalog. */
  productIndex: ProductIndex | null;
  /** The register this device shows and who may key in prices; reloaded with the menu. */
  register: RegisterInfo;
  /** The floor plan's areas and tables (ADR 0025); reloaded with the menu. */
  floor: Floor | null;
  /** A table chosen on the floor plan for a new order, until its first item is added. */
  pendingTable: PendingTable | null;
  setPendingTable: (table: PendingTable | null) => void;
  /** This device's hub, or null in single-device mode (ADR 0019). */
  hub: HubConnection | null;
  /** How sync with the hub is going; null in single-device mode. */
  sync: SyncStatus | null;
  /** While the app looks for a lost hub on the network (M8.5). */
  hubSearching: boolean;
  /** Goes up whenever other devices' changes arrive, so screens can reload. */
  dataVersion: number;
  /** POS items from the hub's plugins (ADR 0018), with the owner's payment types (M12). */
  extras: PosExtras;
  /** Takes integrated payments through the hub (ADR 0027); null in single-device mode. */
  payments: PaymentDriver | null;
  /** Moves this single-device shop to a hub (ADR 0019). */
  moveToHub: (input: { address: string; setupCode: string }) => Promise<void>;
  /** Joins a hub as a new device, from the setup screen. */
  joinHub: (input: { address: string; code: string; deviceName: string }) => Promise<void>;
  /** Follows the hub to a new address, once the hub there knows this device (M7). */
  changeHubAddress: (address: string) => Promise<void>;
  /** Pairs this device again with a new code after it was removed (ADR 0020). */
  rejoinHub: (code: string) => Promise<void>;
  syncNow: () => void;
  /** The customer display's payment view, from the checkout (ADR 0041). */
  setDisplayPayment: DisplayControls["setDisplayPayment"];
  /** A thank-you on the customer display after a payment that closed the order or a part. */
  showThanks: DisplayControls["showThanks"];
  pendingCount: () => Promise<number>;
  /** QR orders on the hub (ADR 0028), or null without a hub or before the first answer. */
  guest: GuestStatus | null;
  /** The hub's QR order calls, or null in single-device mode. */
  guestApi: GuestApi | null;
  /** Asks the hub again, e.g. after accepting a request. */
  refreshGuest: () => void;
  /** Stock on this till (ADR 0040): shown or hidden, the projection's state, a reload signal. */
  stock: StockInfo;
  /** The order being rung up on the register, if any. */
  currentOrderId: string | null;
  setCurrentOrderId: (orderId: string | null) => void;
};

export const PosContextValue = createContext<PosValue | null>(null);

export function usePos(): PosValue {
  const value = useContext(PosContextValue);
  if (!value) throw new Error("usePos must be used inside <PosProvider>");
  return value;
}

/** The POS context, for screens that only render once the device is set up. */
export function useReadyPos(): PosValue & {
  ctx: PosContext;
  staff: StaffMember;
  catalog: Catalog;
  printing: Printing;
  /** Whether this device has a Sunmi built-in printer. */
  sunmi: boolean;
} {
  const value = usePos();
  if (value.status.kind !== "ready" || !value.staff || !value.catalog) {
    throw new Error("The POS is not ready");
  }
  const { ctx, printing, sunmi } = value.status;
  return { ...value, ctx, staff: value.staff, catalog: value.catalog, printing, sunmi };
}
