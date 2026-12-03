import { useState } from "react";
import { View } from "react-native";
import { hubErrorMessage } from "../../pos/hub-messages";
import { useReadyPos } from "../../state/pos-provider";
import { Button, Field, useShared } from "../../ui/components";
import { Text } from "../../ui/text";
import { space } from "../../ui/theme";
import { NearbyHubs } from "./NearbyHubs";

/**
 * Follows the hub to a new address by hand (M7). Since M8.5 the app does this
 * on its own over mDNS; this is for networks where that doesn't work.
 */
export function HubAddress() {
  const shared = useShared();
  const { t, changeHubAddress } = useReadyPos();
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button
        label={t("hub.changeAddress")}
        variant="ghost"
        onPress={() => setOpen(true)}
        testID="hub-change-address"
      />
    );
  }
  return (
    <View style={{ gap: space.sm }}>
      <Text style={shared.subtitle}>{t("hub.changeAddressHint")}</Text>
      <NearbyHubs t={t} onPick={setAddress} />
      <Field
        label={t("hub.newAddress")}
        placeholder={t("join.addressHint")}
        value={address}
        onChangeText={setAddress}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        testID="hub-new-address"
      />
      {error ? <Text style={shared.error}>{error}</Text> : null}
      <Button
        label={t("hub.useAddress")}
        disabled={busy || !address.trim()}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            await changeHubAddress(address);
            setOpen(false);
            setAddress("");
          } catch (caught) {
            setError(hubErrorMessage(t, caught, "join"));
          } finally {
            setBusy(false);
          }
        }}
        testID="hub-use-address"
      />
      <Button label={t("common.cancel")} variant="ghost" onPress={() => setOpen(false)} />
    </View>
  );
}
