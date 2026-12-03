import { qrModules } from "@openkedai/escpos";
import { useMemo } from "react";
import { View } from "react-native";
import { useColors } from "./use-theme";

/**
 * A QR code drawn with views: each row is a few dark runs, so even a pairing
 * link stays at a few hundred views. White border included, black on white in both themes so
 * it scans from a dark screen too.
 */
export function QrCode({
  value,
  size = 220,
  testID,
}: {
  value: string;
  size?: number;
  testID?: string;
}) {
  const rows = useMemo(() => {
    const modules = qrModules(value);
    return modules.map((row) => {
      const runs: { start: number; length: number }[] = [];
      row.forEach((dark, col) => {
        const last = runs.at(-1);
        if (!dark) return;
        if (last && last.start + last.length === col) last.length += 1;
        else runs.push({ start: col, length: 1 });
      });
      return runs;
    });
  }, [value]);
  const c = useColors();
  const quiet = 4;
  const cell = size / (rows.length + quiet * 2);

  return (
    <View
      testID={testID}
      accessibilityRole="image"
      style={{
        width: size,
        height: size,
        backgroundColor: c.paper,
        padding: cell * quiet,
        alignSelf: "center",
      }}
    >
      {rows.map((runs, row) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows never reorder
        <View key={row} style={{ height: cell, flexDirection: "row" }}>
          {runs.map((run) => (
            <View
              key={run.start}
              style={{
                position: "absolute",
                left: run.start * cell,
                width: run.length * cell + 0.5,
                height: cell + 0.5,
                backgroundColor: c.paperInk,
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
