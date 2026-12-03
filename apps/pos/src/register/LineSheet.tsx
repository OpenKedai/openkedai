import { formatMeasure, type OrderLine, sellerOf } from "@openkedai/core";
import type { StaffMember } from "@openkedai/db";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { canChangeSoldBy } from "../pos/sold-by";
import { readWeight } from "../pos/weight";
import { usePos } from "../state/pos-provider";
import { Button, Chip, Field, Sheet, SheetScrollView, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import { Stepper } from "./Stepper";
import { weightProblem } from "./weight-text";

type Props = {
  line: OrderLine | null;
  /** How many seats to offer, for splitting the bill by seat. */
  seats: number;
  /** Who is signed in, and the shop's staff, for who sold the line (ADR 0034). */
  staff: Pick<StaffMember, "id" | "role">;
  members: readonly StaffMember[];
  onClose: () => void;
  onChange: (lineId: string, change: { quantity?: number; seat?: number; soldBy?: string }) => void;
  onVoid: (lineId: string, reason: string) => void;
};

/**
 * Change the quantity (or the weight of a line sold by weight, ADR 0039), seat or seller of a
 * line, or void it with a reason.
 */
export function LineSheet({ line, seats, staff, members, onClose, onChange, onVoid }: Props) {
  const shared = useShared();
  const { t } = usePos();
  const [pieces, setQuantity] = useState(1);
  const [weight, setWeight] = useState("");
  const [seat, setSeat] = useState(0);
  const [soldBy, setSoldBy] = useState("");
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");

  // Reset when another line opens or this one changes, not when the order is merely re-read
  // (a sync arriving), which would wipe a weight being typed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the line's own values are the signal
  useEffect(() => {
    setQuantity(line?.quantity ?? 1);
    setWeight(line?.unit ? formatMeasure(line.quantity) : "");
    setSeat(line?.seat ?? 0);
    setSoldBy(line ? sellerOf(line) : "");
    setVoiding(false);
    setReason("");
  }, [line?.lineId, line?.quantity, line?.seat, line?.soldBy]);

  if (!line) return null;
  const weighed = line.unit ? readWeight(weight, { tare: 0, gross: false }) : null;
  const quantity = weighed ? (weighed.ok ? weighed.quantity : line.quantity) : pieces;
  const seller = sellerOf(line);
  const changed = quantity !== line.quantity || seat !== (line.seat ?? 0) || soldBy !== seller;
  const mayChangeSeller = canChangeSoldBy(staff, line);
  // A removed staff member who sold the line stays listed under their id.
  const sellers = members.some((member) => member.id === seller)
    ? members
    : [...members, { id: seller, name: seller } as StaffMember];
  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{line.name}</Text>
      {voiding ? (
        <Field
          label={t("item.voidReason")}
          value={reason}
          onChangeText={setReason}
          autoFocus
          testID="void-reason"
        />
      ) : (
        <>
          {line.unit && weighed ? (
            <Field
              label={t(`weigh.quantity.${line.unit}`)}
              value={weight}
              onChangeText={setWeight}
              keyboardType="decimal-pad"
              error={weightProblem(t, weighed, line.unit)}
              testID="line-weight"
            />
          ) : (
            <View style={styles.group}>
              <Text style={shared.label}>{t("item.quantity")}</Text>
              <Stepper value={pieces} onChange={setQuantity} />
            </View>
          )}
          <View style={styles.group}>
            <Text style={shared.label}>{t("item.seat")}</Text>
            <SheetScrollView horizontal contentContainerStyle={styles.seats}>
              <Chip label={t("item.shared")} selected={seat === 0} onPress={() => setSeat(0)} />
              {Array.from({ length: Math.max(seats, line.seat ?? 0) }, (_, index) => index + 1).map(
                (number) => (
                  <Chip
                    key={number}
                    label={String(number)}
                    selected={seat === number}
                    onPress={() => setSeat(number)}
                  />
                ),
              )}
            </SheetScrollView>
          </View>
          <View style={styles.group}>
            <Text style={shared.label}>{t("item.soldBy")}</Text>
            {mayChangeSeller ? (
              <SheetScrollView horizontal contentContainerStyle={styles.seats} testID="sold-by">
                {sellers.map((member) => (
                  <Chip
                    key={member.id}
                    label={member.name}
                    selected={soldBy === member.id}
                    onPress={() => setSoldBy(member.id)}
                  />
                ))}
              </SheetScrollView>
            ) : (
              <>
                <Text style={shared.muted}>
                  {sellers.find((member) => member.id === seller)?.name}
                </Text>
                <Text style={shared.subtitle}>{t("item.soldByLocked")}</Text>
              </>
            )}
          </View>
        </>
      )}
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        {voiding ? (
          <Button
            label={t("item.void")}
            variant="danger"
            disabled={!reason.trim()}
            onPress={() => onVoid(line.lineId, reason)}
            style={styles.action}
          />
        ) : (
          <>
            <Button
              label={t("item.void")}
              variant="dangerSecondary"
              onPress={() => setVoiding(true)}
              style={styles.action}
            />
            <Button
              label={t("item.update")}
              disabled={!changed || weighed?.ok === false}
              onPress={() =>
                onChange(line.lineId, {
                  ...(quantity !== line.quantity && { quantity }),
                  ...(seat !== (line.seat ?? 0) && { seat }),
                  ...(soldBy !== seller && { soldBy }),
                })
              }
              style={styles.action}
            />
          </>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  seats: { gap: space.sm },
  // Three buttons on a phone: each as wide as its label and the row shared out, so Malay's
  // "Batalkan item" and "Kemas kini" stay on one line (equal thirds broke them in two).
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  action: { flexGrow: 1, paddingHorizontal: space.md },
});
