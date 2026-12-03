import { Platform, Switch, View } from "react-native";
import { Text } from "./text";
import { font, space, touch } from "./theme";
import { makeStyles, useColors } from "./use-theme";

export function ToggleRow({
  label,
  value,
  onChange,
  testID,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Toggle testID={testID} value={value} onChange={onChange} />
    </View>
  );
}

/**
 * A switch in the brand's colours: amber when on, a white thumb either way (the web build's
 * switches had a teal thumb, which `thumbColor` doesn't reach there: react-native-web's own
 * `activeThumbColor` does).
 */
export function Toggle({
  value,
  onChange,
  testID,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  testID?: string;
}) {
  const c = useColors();
  return (
    <Switch
      testID={testID}
      value={value}
      onValueChange={onChange}
      trackColor={{ true: c.primary, false: c.track }}
      thumbColor={c.thumb}
      ios_backgroundColor={c.track}
      {...(Platform.OS === "web" ? ({ activeThumbColor: c.thumb } as object) : null)}
    />
  );
}

const useStyles = makeStyles((c) => ({
  row: {
    minHeight: touch,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  label: { fontSize: font.body, color: c.text, flex: 1 },
}));
