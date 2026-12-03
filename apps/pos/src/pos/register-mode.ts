import { REGISTER_MODES, type RegisterMode, type ScaleRule } from "@openkedai/core";
import { getLocalSetting, type Outlet, setLocalSetting, updateOutlet } from "@openkedai/db";
import { currentOutlet, type PosContext } from "./context";

/**
 * Which register this device shows (ADR 0038): the outlet's kind, unless this device forces one.
 * A shop with a café counter and a retail till sets the outlet to one and that device to the other.
 */
export type DeviceRegisterMode = "outlet" | RegisterMode;

export const DEVICE_REGISTER_MODES: readonly DeviceRegisterMode[] = ["outlet", ...REGISTER_MODES];

/** Local setting: `outlet` (the default), `restaurant` or `retail`. */
export const REGISTER_MODE_SETTING = "register.mode";

export function outletRegisterMode(outlet: Pick<Outlet, "registerMode">): RegisterMode {
  return outlet.registerMode === "retail" ? "retail" : "restaurant";
}

export async function deviceRegisterMode(ctx: PosContext): Promise<DeviceRegisterMode> {
  const stored = await getLocalSetting(ctx.db, REGISTER_MODE_SETTING);
  return DEVICE_REGISTER_MODES.find((mode) => mode === stored) ?? "outlet";
}

export async function setDeviceRegisterMode(
  ctx: PosContext,
  mode: DeviceRegisterMode,
): Promise<void> {
  await setLocalSetting(ctx.db, REGISTER_MODE_SETTING, mode);
}

export function effectiveRegisterMode(
  outlet: Pick<Outlet, "registerMode">,
  local: DeviceRegisterMode,
): RegisterMode {
  return local === "outlet" ? outletRegisterMode(outlet) : local;
}

/** The register this device shows now. */
export async function registerModeOf(ctx: PosContext): Promise<RegisterMode> {
  const [outlet, local] = await Promise.all([currentOutlet(ctx), deviceRegisterMode(ctx)]);
  return effectiveRegisterMode(outlet, local);
}

/** Changes the outlet's kind of register; it reaches the hub and other devices with the catalog. */
export async function setOutletRegisterMode(ctx: PosContext, mode: RegisterMode): Promise<void> {
  await updateOutlet(ctx.db, ctx.outletId, { registerMode: mode });
}

/**
 * What the screens need to know about the register: its kind, who may key in prices, and the
 * outlet's scale label rules (ADR 0039).
 */
export type RegisterInfo = {
  mode: RegisterMode;
  openPriceRole: Outlet["openPriceRole"];
  scaleRules: readonly ScaleRule[];
  /** The out-of-stock notice when adding an item (ADR 0040). */
  warnOutOfStock: boolean;
  /** The lowest role that may receive, adjust and count stock. */
  stockRole: Outlet["stockRole"];
};

export const DEFAULT_REGISTER: RegisterInfo = {
  mode: "restaurant",
  openPriceRole: "cashier",
  scaleRules: [],
  warnOutOfStock: true,
  stockRole: "manager",
};

export async function loadRegisterInfo(ctx: PosContext): Promise<RegisterInfo> {
  const [outlet, local] = await Promise.all([currentOutlet(ctx), deviceRegisterMode(ctx)]);
  return {
    mode: effectiveRegisterMode(outlet, local),
    openPriceRole: outlet.openPriceRole,
    scaleRules: outlet.scaleBarcodes ?? [],
    warnOutOfStock: outlet.warnOutOfStock,
    stockRole: outlet.stockRole,
  };
}
