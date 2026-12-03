import type { CountryPack, RegisterMode } from "@openkedai/core";
import {
  createDevice,
  createOutlet,
  createStaff,
  getLocalSetting,
  isValidPin,
  newId,
  type SqliteDatabase,
  seedSampleMenu,
  setLocalSetting,
} from "@openkedai/db";
import type { Locale } from "@openkedai/i18n";
import { LOCAL_KEYS } from "./context";

export type SetupInput = {
  outletName: string;
  ownerName: string;
  pin: string;
  /** SST registration number, or null when the shop is not registered. */
  taxRegistrationNumber: string | null;
  sampleMenu: boolean;
  /**
   * What the shop sells (ADR 0038): a restaurant or café, or goods off a shelf. A shop's register
   * opens orders on `retail`, prices include tax and its sample menu is goods with barcodes.
   * Restaurant when left out.
   */
  kind?: RegisterMode;
  /** The language receipts print in; the language chosen for the screens at setup. */
  receiptLanguage?: Locale;
};

export async function isSetUp(db: SqliteDatabase): Promise<boolean> {
  return (await getLocalSetting(db, LOCAL_KEYS.deviceId)) !== undefined;
}

/**
 * First run on a new device in single-device mode: creates the tenant, outlet,
 * this device and the owner, with the country pack's defaults.
 */
export async function setUp(
  db: SqliteDatabase,
  pack: CountryPack,
  input: SetupInput,
): Promise<void> {
  if (await isSetUp(db)) throw new Error("This device is already set up");
  if (!input.outletName.trim() || !input.ownerName.trim()) throw new Error("Names are required");
  if (!isValidPin(input.pin)) throw new RangeError("A PIN is 4 to 8 digits");

  const tenantId = newId();
  const outletId = newId();
  const scope = { tenantId, outletId };
  const kind = input.kind ?? "restaurant";
  await createOutlet(db, {
    id: outletId,
    tenantId,
    code: "K1",
    name: input.outletName.trim(),
    country: pack.country,
    taxRegistrationNumber: input.taxRegistrationNumber?.trim() || null,
    serviceChargeBasisPoints: pack.serviceCharge.defaultRateBasisPoints,
    serviceChargeBase: pack.serviceCharge.base,
    serviceChargeChannels: pack.serviceCharge.channels,
    receiptLanguage: input.receiptLanguage ?? "en",
    registerMode: kind,
    ...(kind === "retail" && { pricing: "inclusive" as const }),
  });
  const device = await createDevice(db, { ...scope, code: "T1", name: "Counter" });
  await createStaff(db, scope, { name: input.ownerName.trim(), role: "owner", pin: input.pin });
  if (input.sampleMenu) await seedSampleMenu(db, scope, kind);

  // Written last: a device only counts as set up once everything above exists.
  await setLocalSetting(db, LOCAL_KEYS.tenantId, tenantId);
  await setLocalSetting(db, LOCAL_KEYS.outletId, outletId);
  await setLocalSetting(db, LOCAL_KEYS.deviceId, device.id);
}
