import { View, type ViewStyle } from "react-native";
import { Text } from "./text";
import { makeStyles, useColors } from "./use-theme";

/**
 * The OpenKedai mark from the website (a shopfront with an awning), drawn with views on its
 * 32-unit grid so the app needs no SVG library.
 */
export function Mark({ size = 28, color }: { size?: number; color?: string }) {
  const c = useColors();
  const fill = color ?? c.primary;
  const unit = size / 32;
  const box = (left: number, top: number, width: number, height: number): ViewStyle => ({
    position: "absolute",
    left: left * unit,
    top: top * unit,
    width: width * unit,
    height: height * unit,
    backgroundColor: fill,
  });
  const scallop = (centre: number): ViewStyle => ({
    ...box(centre - 3.25, 11 - 3.25, 6.5, 6.5),
    borderRadius: 3.25 * unit,
  });
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden>
      {/* The awning and its scalloped edge. */}
      <View style={box(3, 4, 26, 7)} />
      {[6.25, 12.75, 19.25, 25.75].map((centre) => (
        <View key={centre} style={scallop(centre)} />
      ))}
      {/* The shopfront around its door. */}
      <View style={box(5, 16, 8, 12)} />
      <View style={box(19, 16, 8, 12)} />
      <View style={box(13, 16, 6, 4)} />
    </View>
  );
}

/** The name, which isn't translated. */
const OPEN = "Open";
const KEDAI = "Kedai";

/** "Open" in ink and "Kedai" in amber beside the mark, until there's a designed logo. */
export function Wordmark({ size = 22 }: { size?: number }) {
  const styles = useStyles();
  return (
    <View style={styles.row} accessibilityRole="header">
      <Mark size={size * 1.3} />
      <Text style={[styles.name, { fontSize: size }]}>
        {OPEN}
        {/* Nested text sets its own weight: the brand font's weights are separate families. */}
        <Text style={[styles.name, styles.kedai, { fontSize: size }]}>{KEDAI}</Text>
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { fontWeight: "700", color: c.text, letterSpacing: -0.3 },
  kedai: { color: c.primary },
}));
