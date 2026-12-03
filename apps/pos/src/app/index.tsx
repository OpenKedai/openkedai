import { Redirect } from "expo-router";
import { StyleSheet, View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Loading, Screen, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import { Wordmark } from "../ui/Wordmark";

/** Sends the user to setup, login or the register depending on the device's state. */
export default function Index() {
  const shared = useShared();
  const { status, staff, t } = usePos();
  if (status.kind === "loading") return <Loading />;
  if (status.kind === "error") {
    // The app couldn't open its data: say so calmly, centred, rather than in a corner.
    return (
      <Screen>
        <View style={shared.center}>
          <View style={styles.panel}>
            <Wordmark size={20} />
            <Text style={[shared.subtitle, styles.message]}>
              {t("common.error", { message: status.message })}
            </Text>
          </View>
        </View>
      </Screen>
    );
  }
  if (status.kind === "setup") return <Redirect href="/setup" />;
  return <Redirect href={staff ? "/register" : "/login"} />;
}

const styles = StyleSheet.create({
  panel: { alignItems: "center", gap: space.lg, padding: space.xl, maxWidth: 480 },
  message: { textAlign: "center" },
});
