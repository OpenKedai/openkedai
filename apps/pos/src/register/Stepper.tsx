import { View } from "react-native";
import { Button } from "../ui/components";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

export function Stepper({
  value,
  onChange,
  min = 1,
  max,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Button
        label="−"
        variant="secondary"
        onPress={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        style={styles.button}
        labelStyle={styles.glyph}
      />
      <Text style={styles.value} testID="stepper-value">
        {value}
      </Text>
      <Button
        label="+"
        variant="secondary"
        onPress={() => onChange(max === undefined ? value + 1 : Math.min(max, value + 1))}
        disabled={max !== undefined && value >= max}
        style={styles.button}
        labelStyle={styles.glyph}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  button: { width: 56 },
  // At body size, in the brand font, the − was a low speck next to the 22 pt number: the
  // system's font draws both signs centred and the same size. The runners find them by text.
  glyph: { fontFamily: "System", fontSize: font.title, lineHeight: 26 },
  value: {
    fontSize: font.title,
    fontWeight: "700",
    minWidth: 40,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    color: c.text,
  },
}));
