import { INTL_TAGS } from "@openkedai/i18n";
import { useState } from "react";
import { View } from "react-native";
import { removeShopDevice, type ShopDevice, shopDevices } from "../../pos/hub";
import { hubErrorMessage } from "../../pos/hub-messages";
import { useReadyPos } from "../../state/pos-provider";
import { Button, useShared } from "../../ui/components";
import { Text } from "../../ui/text";
import { font, radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

/** The shop's devices; an owner or manager removes another one here (ADR 0020). */
export function HubDevices() {
  const styles = useStyles();
  const shared = useShared();
  const { t, hub, ctx, locale } = useReadyPos();
  const [devices, setDevices] = useState<ShopDevice[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!hub) return null;

  const run = async (work: () => Promise<ShopDevice[]>) => {
    setError(null);
    try {
      setDevices(await work());
    } catch (caught) {
      setError(hubErrorMessage(t, caught, "join"));
    }
  };
  const time = (iso: string) =>
    new Date(iso).toLocaleString(INTL_TAGS[locale], { dateStyle: "short", timeStyle: "short" });

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>{t("hub.devices")}</Text>
      {devices === null ? (
        <Button
          label={t("hub.devices.show")}
          variant="secondary"
          onPress={() => run(() => shopDevices(hub))}
          testID="hub-devices"
        />
      ) : (
        devices.map((device) => (
          <View key={device.id} style={styles.device} testID={`hub-device-${device.code}`}>
            <View style={styles.deviceText}>
              <Text style={styles.name}>
                {device.code} · {device.name}
              </Text>
              <Text style={shared.subtitle}>
                {device.id === ctx.deviceId
                  ? t("hub.devices.this")
                  : device.removedAt
                    ? t("hub.devices.removed")
                    : device.lastSeenAt
                      ? t("hub.devices.lastSeen", { time: time(device.lastSeenAt) })
                      : ""}
              </Text>
            </View>
            {device.id !== ctx.deviceId && !device.removedAt ? (
              confirming === device.id ? (
                <View style={styles.confirm}>
                  <Text style={shared.subtitle}>
                    {t("hub.devices.confirm", { name: device.name })}
                  </Text>
                  <View style={styles.buttons}>
                    <Button
                      label={t("common.cancel")}
                      variant="ghost"
                      size="small"
                      onPress={() => setConfirming(null)}
                    />
                    <Button
                      label={t("hub.devices.remove")}
                      variant="danger"
                      size="small"
                      onPress={() => {
                        setConfirming(null);
                        void run(() => removeShopDevice(hub, device.id));
                      }}
                      testID={`hub-device-confirm-${device.code}`}
                    />
                  </View>
                </View>
              ) : (
                <Button
                  label={t("hub.devices.remove")}
                  variant="secondary"
                  size="small"
                  onPress={() => setConfirming(device.id)}
                  testID={`hub-device-remove-${device.code}`}
                />
              )
            ) : null}
          </View>
        ))
      )}
      {error ? <Text style={shared.error}>{error}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.sm },
  heading: { fontSize: font.body, fontWeight: "700", color: c.text },
  device: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.md,
  },
  deviceText: { flex: 1, minWidth: 160 },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
  confirm: { flexBasis: "100%", gap: space.xs },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm },
}));
