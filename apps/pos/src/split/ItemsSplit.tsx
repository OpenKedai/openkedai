import { billableLines, formatQuantity, type Order, splitUnitsOf } from "@openkedai/core";
import { View } from "react-native";
import type { ItemAssignment } from "../pos/split";
import { usePos } from "../state/pos-provider";
import { Chip } from "../ui/components";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

type Props = {
  order: Order;
  count: number;
  assignment: ItemAssignment;
  onChange: (assignment: ItemAssignment) => void;
};

/**
 * Who pays for what: each unit of each item goes to a part, or an item is shared by all. A line
 * sold by weight is one unit (ADR 0039): one part takes it, or all share it.
 */
export function ItemsSplit({ order, count, assignment, onChange }: Props) {
  const styles = useStyles();
  const { t } = usePos();
  const parts = Array.from({ length: count }, (_, index) => index);
  const set = (lineId: string, value: readonly number[] | "shared") =>
    onChange(new Map(assignment).set(lineId, value));

  return (
    <View style={styles.list}>
      {billableLines(order).map((line) => {
        const assigned = assignment.get(line.lineId) ?? [];
        const shared = assigned === "shared";
        const unitCount = splitUnitsOf(line);
        const units = Array.from({ length: unitCount }, (_, unit) =>
          shared ? -1 : ((assigned as number[])[unit] ?? 0),
        );
        return (
          <View key={line.lineId} style={styles.line}>
            <View style={styles.title}>
              <Text style={styles.name}>
                {line.unit
                  ? `${formatQuantity(line.quantity, line.unit)} ${line.name}`
                  : `${line.quantity} × ${line.name}`}
              </Text>
              <Chip
                label={t("split.share")}
                selected={shared}
                onPress={() => set(line.lineId, shared ? units.map(() => 0) : "shared")}
              />
            </View>
            {shared
              ? null
              : units.map((part, unit) => (
                  // Units of one line are interchangeable; their position is their identity.
                  // biome-ignore lint/suspicious/noArrayIndexKey: see above
                  <View key={unit} style={styles.unit}>
                    {unitCount > 1 ? (
                      <Text style={styles.unitLabel}>
                        {t("split.unit", { number: unit + 1, count: unitCount })}
                      </Text>
                    ) : null}
                    {parts.map((index) => (
                      <Chip
                        key={index}
                        label={t("split.partShort", { number: index + 1 })}
                        selected={part === index}
                        onPress={() => {
                          const next = [...units];
                          next[unit] = index;
                          set(line.lineId, next);
                        }}
                      />
                    ))}
                  </View>
                ))}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  list: { gap: space.md },
  line: {
    gap: space.sm,
    paddingBottom: space.md,
    borderBottomWidth: 1,
    borderBottomColor: c.surfaceMuted,
  },
  title: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  name: { flex: 1, fontSize: font.body, fontWeight: "600", color: c.text },
  unit: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  unitLabel: { fontSize: font.small, color: c.textMuted, minWidth: 56 },
}));
