import {
  formatRate,
  type PricingMode,
  parseRate,
  type SalesChannel,
  type ServiceChargeBase,
} from "@openkedai/core";
import { type Outlet, updateDevice, updateOutlet } from "@openkedai/db";
import { LOCALE_NAMES, LOCALES, type Locale } from "@openkedai/i18n";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { Image, View } from "react-native";
import { currentDevice, currentOutlet } from "../pos/context";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import { Button, Chip, Field, Loading, Segmented, ToggleRow, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { quietZone, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { RegisterSettings } from "./RegisterSettings";

const CHANNELS: SalesChannel[] = ["dine_in", "takeaway", "delivery", "retail"];

/** Shop details, receipt text, SST, pricing, service charge and the DuitNow QR. */
export function OutletPanel() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, syncNow } = useReadyPos();
  const { value, reload } = useAsync(
    async () => ({ outlet: await currentOutlet(ctx), device: await currentDevice(ctx) }),
    [ctx],
  );
  const [draft, setDraft] = useState<Outlet | null>(null);
  const [deviceCode, setDeviceCode] = useState("");
  const [serviceCharge, setServiceCharge] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!value) return;
    setDraft(value.outlet);
    setDeviceCode(value.device.code);
    setServiceCharge(formatRate(value.outlet.serviceChargeBasisPoints).replace("%", ""));
  }, [value]);

  if (!value || !draft) return <Loading />;
  const set = <K extends keyof Outlet>(key: K, fieldValue: Outlet[K]) =>
    setDraft({ ...draft, [key]: fieldValue });
  const rate = parseRate(serviceCharge);

  async function pickQr() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 0.6,
      base64: true,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (asset?.base64)
      set("duitNowQr", `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}`);
  }

  async function save() {
    if (!draft || rate === null) return;
    await updateOutlet(ctx.db, draft.id, {
      name: draft.name.trim(),
      address: draft.address,
      phone: draft.phone,
      code: draft.code.trim().toUpperCase(),
      taxRegistrationNumber: draft.taxRegistrationNumber?.trim() || null,
      pricing: draft.pricing,
      serviceChargeBasisPoints: rate,
      serviceChargeBase: draft.serviceChargeBase,
      serviceChargeChannels: draft.serviceChargeChannels,
      receiptHeader: draft.receiptHeader,
      receiptFooter: draft.receiptFooter,
      receiptLanguage: draft.receiptLanguage,
      receiptSecondLanguage: draft.receiptSecondLanguage,
      kitchenLanguage: draft.kitchenLanguage,
      duitNowQr: draft.duitNowQr,
    });
    if (value)
      await updateDevice(ctx.db, value.device.id, { code: deviceCode.trim().toUpperCase() });
    syncNow(); // the shop's details go to the hub with the catalog
    await reload();
    setMessage(t("settings.saved"));
  }

  return (
    <View style={styles.panel}>
      <RegisterSettings />
      <Field
        label={t("settings.name")}
        value={draft.name}
        onChangeText={(text) => set("name", text)}
      />
      <Field
        label={t("settings.address")}
        value={draft.address}
        onChangeText={(text) => set("address", text)}
        multiline
      />
      <Field
        label={t("settings.phone")}
        value={draft.phone}
        onChangeText={(text) => set("phone", text)}
        keyboardType="phone-pad"
      />
      <View style={styles.pair}>
        <View style={styles.half}>
          <Field
            label={t("settings.outletCode")}
            value={draft.code}
            onChangeText={(text) => set("code", text)}
            autoCapitalize="characters"
            maxLength={6}
          />
        </View>
        <View style={styles.half}>
          <Field
            label={t("settings.deviceCode")}
            value={deviceCode}
            onChangeText={setDeviceCode}
            autoCapitalize="characters"
            maxLength={6}
          />
        </View>
      </View>
      <Field
        label={t("settings.sstNumber")}
        value={draft.taxRegistrationNumber ?? ""}
        onChangeText={(text) => set("taxRegistrationNumber", text)}
        autoCapitalize="characters"
      />
      <Text style={shared.label}>{t("settings.pricing")}</Text>
      <Segmented<PricingMode>
        options={[
          { value: "exclusive", label: t("settings.pricing.exclusive") },
          { value: "inclusive", label: t("settings.pricing.inclusive") },
        ]}
        value={draft.pricing}
        onChange={(pricing) => set("pricing", pricing)}
      />
      <Field
        label={t("settings.serviceCharge")}
        value={serviceCharge}
        onChangeText={setServiceCharge}
        keyboardType="decimal-pad"
        error={rate === null ? t("settings.error.rate") : null}
      />
      <Text style={shared.label}>{t("settings.serviceChargeBase")}</Text>
      <Segmented<ServiceChargeBase>
        options={[
          { value: "before_tax", label: t("settings.serviceChargeBase.before_tax") },
          { value: "after_tax", label: t("settings.serviceChargeBase.after_tax") },
        ]}
        value={draft.serviceChargeBase}
        onChange={(base) => set("serviceChargeBase", base)}
      />
      <Text style={shared.label}>{t("settings.serviceChargeChannels")}</Text>
      {CHANNELS.map((channel) => (
        <ToggleRow
          key={channel}
          label={t(`channel.${channel}`)}
          value={draft.serviceChargeChannels.includes(channel)}
          onChange={(on) =>
            set(
              "serviceChargeChannels",
              on
                ? [...draft.serviceChargeChannels, channel]
                : draft.serviceChargeChannels.filter((c) => c !== channel),
            )
          }
        />
      ))}
      <Field
        label={t("settings.receiptHeader")}
        value={draft.receiptHeader}
        onChangeText={(text) => set("receiptHeader", text)}
        multiline
      />
      <Field
        label={t("settings.receiptFooter")}
        value={draft.receiptFooter}
        onChangeText={(text) => set("receiptFooter", text)}
        multiline
      />
      <LanguageChoice
        label={t("settings.receiptLanguage")}
        value={draft.receiptLanguage}
        onChange={(locale) => set("receiptLanguage", locale ?? "en")}
      />
      <LanguageChoice
        label={t("settings.receiptSecondLanguage")}
        value={draft.receiptSecondLanguage}
        onChange={(locale) => set("receiptSecondLanguage", locale)}
        empty={t("settings.language.none")}
      />
      <LanguageChoice
        label={t("settings.kitchenLanguage")}
        value={draft.kitchenLanguage}
        onChange={(locale) => set("kitchenLanguage", locale)}
        empty={t("settings.language.sameAsReceipt")}
      />
      <Text style={shared.label}>{t("settings.duitNowQr")}</Text>
      {draft.duitNowQr ? (
        <Image source={{ uri: draft.duitNowQr }} style={styles.qr} resizeMode="contain" />
      ) : null}
      <View style={styles.pair}>
        <Button
          label={t("settings.chooseImage")}
          variant="secondary"
          onPress={pickQr}
          style={styles.half}
        />
        {draft.duitNowQr ? (
          <Button
            label={t("settings.removeImage")}
            variant="secondary"
            onPress={() => set("duitNowQr", null)}
            style={styles.half}
          />
        ) : null}
      </View>
      {message ? <Text style={styles.saved}>{message}</Text> : null}
      <Button
        label={t("settings.save")}
        onPress={save}
        disabled={rate === null || !draft.name.trim()}
      />
    </View>
  );
}

/** A language to pick, each named in itself; `empty` adds a "none" choice first. */
function LanguageChoice({
  label,
  value,
  onChange,
  empty,
}: {
  label: string;
  value: Locale | null;
  onChange: (locale: Locale | null) => void;
  empty?: string;
}) {
  const styles = useStyles();
  const shared = useShared();
  return (
    <View style={styles.choice}>
      <Text style={shared.label}>{label}</Text>
      <View style={styles.chips}>
        {empty ? (
          <Chip label={empty} selected={value === null} onPress={() => onChange(null)} />
        ) : null}
        {LOCALES.map((locale) => (
          <Chip
            key={locale}
            label={LOCALE_NAMES[locale]}
            selected={value === locale}
            onPress={() => onChange(locale)}
          />
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, scheme) => ({
  choice: { gap: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  panel: { gap: space.md },
  pair: { flexDirection: "row", gap: space.md },
  half: { flex: 1 },
  qr: {
    width: 180 + 2 * quietZone(scheme),
    height: 180 + 2 * quietZone(scheme),
    borderRadius: radius.md,
    backgroundColor: c.paper,
    borderWidth: quietZone(scheme),
    borderColor: c.paper,
  },
  saved: { color: c.success },
}));
