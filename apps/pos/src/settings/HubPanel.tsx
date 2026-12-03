import { INTL_TAGS } from "@openkedai/i18n";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { createPairing } from "../pos/hub";
import { hubErrorMessage } from "../pos/hub-messages";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, useShared } from "../ui/components";
import { QrCode } from "../ui/QrCode";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { BackOfficeCode } from "./hub/BackOfficeCode";
import { HubAddress } from "./hub/HubAddress";
import { HubDevices } from "./hub/HubDevices";
import { HubRemoved } from "./hub/HubRemoved";
import { StockStatusLine } from "./StockStatusLine";

/**
 * Hub mode (ADR 0019): move a single-device shop to a hub, or, once connected,
 * see how sync is going and pair another device.
 */
export function HubPanel() {
  const pos = useReadyPos();
  return pos.hub ? <Connected /> : <SingleDevice />;
}

function SingleDevice() {
  const styles = useStyles();
  const shared = useShared();
  const { t, moveToHub, staff } = useReadyPos();
  const [address, setAddress] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function move() {
    setBusy(true);
    setError(null);
    try {
      await moveToHub({ address, setupCode });
    } catch (caught) {
      setError(hubErrorMessage(t, caught, "claim"));
    } finally {
      setBusy(false);
    }
  }

  // Only an owner or manager may move the shop.
  if (staff.role === "cashier") {
    return (
      <View style={styles.panel}>
        <Text style={shared.subtitle}>{t("hub.singleDevice")}</Text>
        <StockStatusLine />
      </View>
    );
  }
  return (
    <View style={styles.panel}>
      <Text style={shared.subtitle}>{t("hub.singleDevice")}</Text>
      <StockStatusLine />
      <Field
        label={t("hub.address")}
        placeholder={t("join.addressHint")}
        value={address}
        onChangeText={setAddress}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        testID="hub-address"
      />
      <Field
        label={t("hub.setupCode")}
        value={setupCode}
        onChangeText={setSetupCode}
        autoCapitalize="characters"
        autoCorrect={false}
        testID="hub-setup-code"
      />
      {error ? <Text style={shared.error}>{error}</Text> : null}
      <Button
        label={t("hub.move")}
        onPress={move}
        disabled={busy || !address.trim() || !setupCode.trim()}
        testID="hub-move"
      />
    </View>
  );
}

function Connected() {
  const styles = useStyles();
  const shared = useShared();
  const { t, hub, sync, hubSearching, syncNow, pendingCount, dataVersion, staff, locale } =
    useReadyPos();
  const [pending, setPending] = useState<number | null>(null);
  const [pairing, setPairing] = useState<Awaited<ReturnType<typeof createPairing>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: recount whenever a sync finishes
  useEffect(() => {
    void pendingCount().then(setPending);
  }, [pendingCount, sync?.state, dataVersion]);

  if (!hub) return null;
  const state = sync?.state ?? "idle";
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(INTL_TAGS[locale], { hour: "2-digit", minute: "2-digit" });
  // A removed device can only be paired again; nothing else here would work.
  const removed = sync?.stoppedBy === "unauthorized";
  const canPair = staff.role !== "cashier" && !removed;

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>{t("hub.connectedTo", { name: hub.name })}</Text>
      <Text style={shared.subtitle}>{t("hub.url", { url: hub.url })}</Text>
      {removed ? <HubRemoved /> : null}
      <View
        style={[styles.status, state === "idle" || state === "syncing" ? styles.ok : styles.bad]}
      >
        <Text style={styles.statusText} testID="hub-status">
          {state === "error"
            ? t("hub.status.error", { message: sync?.error ?? "" })
            : t(`hub.status.${state}`)}
        </Text>
        {removed ? null : (
          <Text style={shared.subtitle}>{sync?.live ? t("hub.live") : t("hub.notLive")}</Text>
        )}
        {hubSearching ? (
          <Text style={shared.subtitle} testID="hub-searching">
            {t("hub.searching")}
          </Text>
        ) : null}
        {sync?.lastSyncAt ? (
          <Text style={shared.subtitle}>{t("hub.lastSync", { time: time(sync.lastSyncAt) })}</Text>
        ) : null}
        {sync?.lastCatalogApply ? (
          // How long this device took to apply the menu, for the 2,000-item check (ADR 0038).
          <Text style={shared.subtitle} testID="hub-catalog-apply">
            {t("hub.catalogApply", {
              count: sync.lastCatalogApply.products,
              seconds: (sync.lastCatalogApply.ms / 1000).toFixed(2),
            })}
          </Text>
        ) : null}
        <StockStatusLine />
        {pending ? (
          <Text style={shared.subtitle}>{t("hub.pending", { count: pending })}</Text>
        ) : null}
        {sync?.rejected.length ? (
          <Text style={shared.error}>{t("hub.rejected", { count: sync.rejected.length })}</Text>
        ) : null}
      </View>
      <Button
        label={t("hub.syncNow")}
        variant="secondary"
        onPress={syncNow}
        testID="hub-sync-now"
      />

      {canPair ? (
        <Button
          label={t("hub.pair")}
          onPress={async () => {
            setError(null);
            try {
              setPairing(await createPairing(hub));
            } catch (caught) {
              setError(hubErrorMessage(t, caught, "join"));
            }
          }}
          testID="hub-pair"
        />
      ) : null}
      {error ? <Text style={shared.error}>{error}</Text> : null}
      {pairing ? (
        <View style={styles.pairing}>
          <Text style={shared.subtitle}>{t("hub.pairHint")}</Text>
          <QrCode value={pairing.link} testID="hub-pair-qr" />
          <Text style={styles.code} testID="hub-pair-code">
            {t("hub.pairCode", { code: pairing.code })}
          </Text>
          <Text style={shared.subtitle}>
            {t("hub.url", { url: pairing.addresses[0] ?? hub.url })}
          </Text>
          <Text style={shared.subtitle}>
            {t("hub.pairExpires", { time: time(pairing.expiresAt) })}
          </Text>
          <Button label={t("common.done")} variant="ghost" onPress={() => setPairing(null)} />
        </View>
      ) : null}
      <HubAddress />
      {canPair ? (
        <>
          <HubDevices />
          <BackOfficeCode />
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.md },
  heading: { fontSize: font.large, fontWeight: "700", color: c.text },
  status: { borderRadius: radius.md, padding: space.lg, gap: space.xs },
  ok: { backgroundColor: c.successSoft },
  bad: { backgroundColor: c.dangerSoft },
  statusText: { fontSize: font.body, fontWeight: "600", color: c.text },
  pairing: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.md,
    alignItems: "stretch",
  },
  code: {
    fontSize: font.hero,
    fontWeight: "700",
    textAlign: "center",
    color: c.text,
    letterSpacing: 2,
  },
}));
