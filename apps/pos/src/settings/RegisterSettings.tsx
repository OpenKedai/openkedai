import type { RegisterMode } from "@openkedai/core";
import { useState } from "react";
import { View } from "react-native";
import { currentOutlet } from "../pos/context";
import { PRICE_ROLES, type StaffRole, setOpenPriceRole } from "../pos/price-entry";
import {
  type DeviceRegisterMode,
  deviceRegisterMode,
  outletRegisterMode,
  setDeviceRegisterMode,
  setOutletRegisterMode,
} from "../pos/register-mode";
import { STOCK_ROLES, setStockRole, setWarnOutOfStock } from "../pos/stock-settings";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Segmented, ToggleRow, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * The kind of register (ADR 0038): the shop's, who may key in prices at the till, and this
 * device's own choice. Each applies at once; the shop's go to the hub with the menu.
 */
export function RegisterSettings() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, register, reloadCatalog, syncNow, stock, staff } = useReadyPos();
  const { value, reload } = useAsync(
    async () => ({
      outlet: outletRegisterMode(await currentOutlet(ctx)),
      device: await deviceRegisterMode(ctx),
    }),
    [ctx],
  );
  const [busy, setBusy] = useState(false);
  if (!value) return null;

  const apply = async (change: () => Promise<void>, toHub = true) => {
    setBusy(true);
    try {
      await change();
      if (toHub) syncNow();
      await reloadCatalog();
      await reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.section} testID="register-settings">
      <Text style={styles.title}>{t("register.mode.title")}</Text>
      <Text style={shared.subtitle}>{t("register.mode.intro")}</Text>
      <Segmented<RegisterMode>
        options={[
          { value: "restaurant", label: t("register.mode.restaurant") },
          { value: "retail", label: t("register.mode.retail") },
        ]}
        value={value.outlet}
        onChange={(mode) => !busy && void apply(() => setOutletRegisterMode(ctx, mode))}
        testID="register-mode"
      />
      <Text style={shared.label}>{t("register.mode.device")}</Text>
      <Segmented<DeviceRegisterMode>
        options={[
          { value: "outlet", label: t("register.mode.outlet") },
          { value: "restaurant", label: t("register.mode.restaurant") },
          { value: "retail", label: t("register.mode.retail") },
        ]}
        value={value.device}
        onChange={(mode) => !busy && void apply(() => setDeviceRegisterMode(ctx, mode), false)}
        fit="labels"
        testID="device-register-mode"
      />
      <Text style={styles.hint}>{t("register.mode.deviceHint")}</Text>
      <Text style={shared.label}>{t("settings.openPriceRole")}</Text>
      <Segmented<StaffRole>
        options={PRICE_ROLES.map((role) => ({
          value: role,
          label: t(`settings.openPriceRole.${role}`),
        }))}
        value={register.openPriceRole}
        onChange={(role) => !busy && void apply(() => setOpenPriceRole(ctx, role))}
        fit="labels"
        testID="open-price-role"
      />
      {stock.shown ? (
        // Stock (ADR 0040): the out-of-stock notice and who manages stock (an owner changes it).
        <View style={styles.stock} testID="stock-settings">
          <Text style={styles.title}>{t("settings.stock")}</Text>
          <ToggleRow
            label={t("settings.warnOutOfStock")}
            value={register.warnOutOfStock}
            onChange={(on) => !busy && void apply(() => setWarnOutOfStock(ctx, on))}
            testID="warn-out-of-stock"
          />
          <Text style={styles.hint}>{t("settings.warnOutOfStockHint")}</Text>
          <Text style={shared.label}>{t("settings.stockRole")}</Text>
          {staff.role === "owner" ? (
            <Segmented<StaffRole>
              options={STOCK_ROLES.map((role) => ({
                value: role,
                label: t(`settings.stockRole.${role}`),
              }))}
              value={register.stockRole}
              onChange={(role) => !busy && void apply(() => setStockRole(ctx, staff, role))}
              fit="labels"
              testID="stock-role"
            />
          ) : (
            <Text style={shared.subtitle}>
              {t(`settings.stockRole.${register.stockRole}`)}. {t("settings.stockRoleOwner")}
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  section: {
    gap: space.sm,
    paddingBottom: space.lg,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  title: { fontSize: font.large, fontWeight: "700", color: c.text },
  hint: { fontSize: font.small, color: c.textMuted },
  stock: { gap: space.sm, marginTop: space.md },
}));
