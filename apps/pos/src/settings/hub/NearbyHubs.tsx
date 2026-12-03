import type { Translate } from "@openkedai/i18n";
import type { NearbyHub } from "@openkedai/sync";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { browseHubs } from "../../discovery/browse";
import { hubsNearby } from "../../pos/discovery";
import { Button, useShared } from "../../ui/components";
import { Tap } from "../../ui/Tap";
import { Text } from "../../ui/text";
import { font, radius, space } from "../../ui/theme";
import { makeStyles } from "../../ui/use-theme";

/**
 * Hubs advertising on this network (M8.5); tapping one fills in its address.
 * Shows nothing where the app can't browse the network (the web preview).
 */
export function NearbyHubs({ t, onPick }: { t: Translate; onPick: (url: string) => void }) {
  const styles = useStyles();
  const shared = useShared();
  const [hubs, setHubs] = useState<NearbyHub[] | null>(null);

  const look = useCallback(async () => {
    setHubs(null);
    setHubs(await hubsNearby(browseHubs));
  }, []);

  useEffect(() => {
    if (browseHubs) void look();
  }, [look]);

  if (!browseHubs) return null;
  return (
    <View style={styles.box}>
      <Text style={styles.heading}>{t("join.nearby")}</Text>
      {hubs === null ? <Text style={shared.subtitle}>{t("join.nearbySearching")}</Text> : null}
      {hubs?.length === 0 ? <Text style={shared.subtitle}>{t("join.nearbyNone")}</Text> : null}
      {hubs?.map((hub) => (
        <Tap
          key={hub.hubId ?? hub.urls[0]}
          accessibilityRole="button"
          onPress={() => onPick(hub.urls[0] ?? "")}
          style={styles.hub}
          testID="nearby-hub"
        >
          <Text style={styles.name}>{hub.name}</Text>
          <Text style={shared.subtitle}>{hub.urls[0]}</Text>
        </Tap>
      ))}
      {hubs !== null ? (
        <Button label={t("join.nearbyAgain")} variant="ghost" onPress={() => void look()} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: space.sm },
  heading: { fontSize: font.body, fontWeight: "700", color: c.text },
  hub: {
    backgroundColor: c.surface,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.xs,
  },
  name: { fontSize: font.body, fontWeight: "600", color: c.text },
}));
