import { INTL_TAGS } from "@openkedai/i18n";
import type { DisplayPairingCode } from "@openkedai/sync";
import { useCallback, useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { createDisplayPairing, displayAddress, tillDisplays } from "../pos/display-pairing";
import { removeShopDevice, type ShopDevice, shopDevices } from "../pos/hub";
import { hubHas } from "../pos/hub-features";
import { hubErrorMessage } from "../pos/hub-messages";
import { useReadyPos } from "../state/pos-provider";
import { Button, useShared } from "../ui/components";
import { QrCode } from "../ui/QrCode";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** The customer display's page in the docs: what it needs (a hub) and how to pair one. */
const DOCS = "https://docs.openkedai.com/customer-display/";

/**
 * Settings → Customer display (ADR 0041), for owners and managers: pair a display to follow this
 * till (the code, its QR and the address to open), and this till's displays with Remove. Without
 * a hub, says one is needed.
 */
export function DisplayPanel() {
  const styles = useStyles();
  const shared = useShared();
  const { t, hub, ctx, locale } = useReadyPos();
  const [pairing, setPairing] = useState<DisplayPairingCode | null>(null);
  const [displays, setDisplays] = useState<ShopDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = hub !== null && hubHas(hub, "customer-display");

  const run = useCallback(
    async (work: () => Promise<void>) => {
      setError(null);
      try {
        await work();
      } catch (caught) {
        setError(hubErrorMessage(t, caught, "join"));
      }
    },
    [t],
  );
  const refresh = useCallback(
    () =>
      run(async () => {
        if (hub) setDisplays(tillDisplays(await shopDevices(hub), ctx.deviceId));
      }),
    [run, hub, ctx.deviceId],
  );
  useEffect(() => {
    if (ready) void refresh();
  }, [ready, refresh]);

  if (!ready) {
    return (
      <View style={styles.panel}>
        <Text style={styles.heading}>{t("settings.display")}</Text>
        <Text style={styles.body}>{t("settings.display.intro")}</Text>
        <Text style={styles.body} testID="display-needs-hub">
          {t("settings.display.needsHub")}
        </Text>
        <Button
          label={t("settings.display.learnMore")}
          variant="secondary"
          onPress={() => void Linking.openURL(DOCS)}
        />
      </View>
    );
  }

  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(INTL_TAGS[locale], { hour: "2-digit", minute: "2-digit" });
  const pair = () => run(async () => setPairing(await createDisplayPairing(hub)));

  return (
    <View style={styles.panel} testID="display-settings">
      <Text style={styles.heading}>{t("settings.display")}</Text>
      <Text style={styles.body}>{t("settings.display.intro")}</Text>
      {pairing ? (
        <View style={styles.card}>
          <Text style={shared.label}>{t("display.code")}</Text>
          <Text style={styles.code} testID="display-pairing-code">
            {pairing.code}
          </Text>
          <View style={styles.qr}>
            <QrCode value={pairing.link} size={200} testID="display-pairing-qr" />
          </View>
          <Text style={styles.body}>
            {t("settings.display.open", { address: displayAddress(pairing) })}
          </Text>
          <Text style={shared.subtitle}>
            {t("settings.display.expires", { time: time(pairing.expiresAt) })}
          </Text>
          <View style={styles.buttons}>
            <Button
              label={t("settings.display.newCode")}
              variant="secondary"
              onPress={() => void pair()}
            />
            <Button
              label={t("common.done")}
              variant="ghost"
              onPress={() => {
                setPairing(null);
                void refresh();
              }}
              testID="display-pairing-done"
            />
          </View>
        </View>
      ) : (
        <Button
          label={t("settings.display.pair")}
          onPress={() => void pair()}
          testID="display-pair"
        />
      )}
      {displays && displays.length === 0 ? (
        <Text style={shared.subtitle}>{t("settings.display.none")}</Text>
      ) : null}
      {(displays ?? []).map((display) => (
        <View key={display.id} style={styles.display} testID={`display-${display.code}`}>
          <View style={styles.displayText}>
            <Text style={styles.name}>
              {display.code} · {display.name}
            </Text>
            <Text style={shared.subtitle}>{t("settings.display.connected")}</Text>
          </View>
          <Button
            label={t("settings.display.remove")}
            variant="dangerSecondary"
            size="small"
            onPress={() =>
              void run(async () => {
                await removeShopDevice(hub, display.id);
                await refresh();
              })
            }
            testID={`display-remove-${display.code}`}
          />
        </View>
      ))}
      {error ? <Text style={shared.error}>{error}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.md },
  heading: { fontSize: font.large, fontWeight: "700", color: c.text },
  body: { fontSize: font.body, color: c.text },
  card: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  code: {
    fontSize: font.hero,
    fontWeight: "700",
    letterSpacing: 2,
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  qr: { alignItems: "center", paddingVertical: space.sm },
  buttons: { flexDirection: "row", gap: space.sm, flexWrap: "wrap" },
  display: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  displayText: { flex: 1, gap: space.xs },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
}));
