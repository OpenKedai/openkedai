import { INTL_TAGS } from "@openkedai/i18n";
import { useState } from "react";
import { View } from "react-native";
import { backOfficeCode } from "../../pos/hub";
import { hubErrorMessage } from "../../pos/hub-messages";
import { useReadyPos } from "../../state/pos-provider";
import { Button, useShared } from "../../ui/components";
import { Text } from "../../ui/text";
import { font, radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

/** A one-time code for the owner or manager using this device to sign in to the back office. */
export function BackOfficeCode() {
  const styles = useStyles();
  const shared = useShared();
  const { t, hub, staff, locale } = useReadyPos();
  const [code, setCode] = useState<Awaited<ReturnType<typeof backOfficeCode>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!hub) return null;
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(INTL_TAGS[locale], { hour: "2-digit", minute: "2-digit" });
  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>{t("hub.backOffice")}</Text>
      <Text style={shared.subtitle}>{t("hub.backOfficeHint")}</Text>
      {code ? (
        <View style={styles.card}>
          <Text style={styles.text}>{t("hub.backOfficeCode", { url: code.address })}</Text>
          <Text style={styles.code} testID="hub-back-office-code">
            {code.code}
          </Text>
          <Text style={shared.subtitle}>
            {t("hub.backOfficeExpires", { time: time(code.expiresAt) })}
          </Text>
          <Button label={t("common.done")} variant="ghost" onPress={() => setCode(null)} />
        </View>
      ) : (
        <Button
          label={t("hub.backOfficeGet")}
          variant="secondary"
          onPress={async () => {
            setError(null);
            try {
              setCode(await backOfficeCode(hub, staff.id));
            } catch (caught) {
              setError(hubErrorMessage(t, caught, "join"));
            }
          }}
          testID="hub-back-office"
        />
      )}
      {error ? <Text style={shared.error}>{error}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.sm },
  heading: { fontSize: font.body, fontWeight: "700", color: c.text },
  card: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.sm,
  },
  text: { fontSize: font.body, color: c.text },
  code: {
    fontSize: font.hero,
    fontWeight: "700",
    textAlign: "center",
    color: c.text,
    letterSpacing: 2,
  },
}));
