import type { RegisterMode } from "@openkedai/core";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Button, Field, Screen, Segmented, ToggleRow, useShared } from "../ui/components";
import { LanguagePicker } from "../ui/LanguagePicker";
import { Text, type TextInputRef } from "../ui/text";
import { space } from "../ui/theme";
import { Wordmark } from "../ui/Wordmark";

export default function Setup() {
  const styles = useShared();
  const { t, locale, completeSetup } = usePos();
  const router = useRouter();
  const [outletName, setOutletName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [pin, setPin] = useState("");
  const [registered, setRegistered] = useState(true);
  const [sstNumber, setSstNumber] = useState("");
  const [sampleMenu, setSampleMenu] = useState(true);
  const [kind, setKind] = useState<RegisterMode>("restaurant");
  const [error, setError] = useState<string | null>(null);
  // The keyboard's Next key walks the fields; Done on the last one starts.
  const ownerField = useRef<TextInputRef>(null);
  const pinField = useRef<TextInputRef>(null);
  const sstField = useRef<TextInputRef>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!outletName.trim() || !ownerName.trim()) return setError(t("setup.error.name"));
    if (!/^\d{4,8}$/.test(pin)) return setError(t("setup.error.pin"));
    if (registered && !sstNumber.trim()) return setError(t("setup.error.sst"));
    setBusy(true);
    try {
      await completeSetup({
        outletName,
        ownerName,
        pin,
        taxRegistrationNumber: registered ? sstNumber : null,
        sampleMenu,
        kind,
        receiptLanguage: locale,
      });
      // The screens start over at the PIN pad (useStartOver).
    } catch (caught) {
      setError(t("common.error", { message: String(caught) }));
      setBusy(false);
    }
  }

  return (
    <Screen scroll>
      <View style={{ width: "100%", maxWidth: 520, alignSelf: "center", gap: space.lg }}>
        <LanguagePicker />
        <Wordmark />
        <Text style={styles.title}>{t("setup.title")}</Text>
        <Text style={styles.subtitle}>{t("setup.intro")}</Text>
        <Field
          label={t("setup.outletName")}
          value={outletName}
          onChangeText={setOutletName}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => ownerField.current?.focus()}
          testID="setup-outlet-name"
        />
        <Field
          label={t("setup.ownerName")}
          ref={ownerField}
          value={ownerName}
          onChangeText={setOwnerName}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => pinField.current?.focus()}
          testID="setup-owner-name"
        />
        <Field
          ref={pinField}
          label={t("setup.pin")}
          value={pin}
          onChangeText={(text) => setPin(text.replace(/\D/g, ""))}
          keyboardType="number-pad"
          secureTextEntry
          maxLength={8}
          returnKeyType={registered ? "next" : "done"}
          submitBehavior={registered ? "submit" : "blurAndSubmit"}
          onSubmitEditing={() => (registered ? sstField.current?.focus() : submit())}
          testID="setup-pin"
        />
        <ToggleRow label={t("setup.sstRegistered")} value={registered} onChange={setRegistered} />
        {registered ? (
          <Field
            label={t("setup.sstNumber")}
            ref={sstField}
            value={sstNumber}
            onChangeText={setSstNumber}
            autoCapitalize="characters"
            returnKeyType="done"
            onSubmitEditing={submit}
            testID="setup-sst"
          />
        ) : null}
        <View style={{ gap: space.xs }}>
          <Text style={styles.label}>{t("setup.kind")}</Text>
          <Segmented<RegisterMode>
            options={[
              { value: "restaurant", label: t("setup.kind.restaurant") },
              { value: "retail", label: t("setup.kind.retail") },
            ]}
            value={kind}
            onChange={setKind}
            testID="setup-kind"
          />
        </View>
        <ToggleRow
          label={t(kind === "retail" ? "setup.sampleGoods" : "setup.sampleMenu")}
          value={sampleMenu}
          onChange={setSampleMenu}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button label={t("setup.start")} onPress={submit} disabled={busy} testID="setup-start" />
        <Button
          label={t("setup.join")}
          variant="ghost"
          onPress={() => router.push("/join")}
          testID="setup-join"
        />
      </View>
    </Screen>
  );
}
