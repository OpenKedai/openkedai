import type { BillPart } from "@openkedai/core";
import { View } from "react-native";
import { useReadyPos } from "../state/pos-provider";
import { Tap } from "../ui/Tap";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/** A split bill's parts: tap one to pay it; paid parts are ticked and can't be chosen. */
export function PartPicker({
  parts,
  selected,
  onSelect,
}: {
  parts: BillPart[];
  selected: string | null;
  onSelect: (partId: string) => void;
}) {
  const styles = useStyles();
  const { t, money } = useReadyPos();
  return (
    <View style={styles.parts} testID="parts">
      {parts.map((part) => {
        const chosen = part.partId === selected;
        return (
          <Tap
            key={part.partId}
            accessibilityRole="button"
            accessibilityState={{ selected: chosen, disabled: !!part.closed }}
            disabled={!!part.closed}
            onPress={() => onSelect(part.partId)}
            style={[styles.part, chosen && styles.chosen, part.closed && styles.closed]}
            testID={`part-${part.number}`}
          >
            <Text style={styles.label}>
              {part.seat === undefined
                ? t("split.part", { number: part.number })
                : t("split.seatPart", { number: part.number, seat: part.seat })}
            </Text>
            <Text style={styles.amount}>
              {part.closed ? t("checkout.paid") : money(part.balance)}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  parts: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  part: {
    minWidth: 110,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: c.border,
    backgroundColor: c.surface,
    gap: 2,
  },
  chosen: { borderColor: c.primary, backgroundColor: c.primarySoft },
  closed: { backgroundColor: c.successSoft, borderColor: c.success },
  label: { fontSize: font.small, color: c.textMuted, fontWeight: "600" },
  amount: {
    fontSize: font.large,
    fontWeight: "700",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
}));
