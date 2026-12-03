import { useState } from "react";
import { View } from "react-native";
import { hubErrorMessage } from "../../pos/hub-messages";
import { useReadyPos } from "../../state/pos-provider";
import { Button, Field, useShared } from "../../ui/components";
import { Text } from "../../ui/text";
import { font, radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

/** Shown when the hub no longer knows this device: why, and pairing it again with a new code. */
export function HubRemoved() {
  const styles = useStyles();
  const shared = useShared();
  const { t, rejoinHub } = useReadyPos();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <View style={styles.box} testID="hub-removed">
      <Text style={styles.text}>{t("hub.removed")}</Text>
      <Field
        label={t("hub.rejoinCode")}
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        autoCorrect={false}
        testID="hub-rejoin-code"
      />
      {error ? <Text style={shared.error}>{error}</Text> : null}
      <Button
        label={t("hub.rejoin")}
        disabled={busy || !code.trim()}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            await rejoinHub(code);
            setCode("");
          } catch (caught) {
            setError(hubErrorMessage(t, caught, "join"));
          } finally {
            setBusy(false);
          }
        }}
        testID="hub-rejoin"
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: {
    backgroundColor: c.dangerSoft,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.sm,
  },
  text: { fontSize: font.body, color: c.text },
}));
