import { parseMoney } from "@openkedai/core";
import { archive, type ModifierGroup, saveModifierGroup, schema } from "@openkedai/db";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { scopeOf } from "../pos/context";
import { useReadyPos } from "../state/pos-provider";
import { Button, Field, Sheet, SheetScrollView, Toggle, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import { amountText } from "./amount-text";

type Props = { group: ModifierGroup | null; onDone: () => void; onCancel: () => void };
type Draft = { id?: string; name: string; price: string; perLine: boolean };

export function ModifierGroupForm({ group, onDone, onCancel }: Props) {
  const shared = useShared();
  const { t, ctx } = useReadyPos();
  const { minorUnits } = ctx.pack.currency;
  const [name, setName] = useState(group?.name ?? "");
  const [minSelect, setMinSelect] = useState(String(group?.minSelect ?? 0));
  const [maxSelect, setMaxSelect] = useState(String(group?.maxSelect ?? 1));
  const [options, setOptions] = useState<Draft[]>(
    group?.modifiers.map((modifier) => ({
      id: modifier.id,
      name: modifier.name,
      price: amountText(modifier.price, minorUnits),
      perLine: modifier.per === "line",
    })) ?? [{ name: "", price: "0", perLine: false }],
  );

  const min = Number.parseInt(minSelect || "0", 10);
  const max = Number.parseInt(maxSelect || "0", 10);
  const parsed = options.map((option) => ({
    ...option,
    amount: parseMoney(option.price, minorUnits),
  }));
  const valid =
    name.trim() !== "" &&
    max >= 1 &&
    min <= max &&
    parsed.every((option) => option.name.trim() && option.amount !== null);
  const update = (index: number, change: Partial<Draft>) =>
    setOptions((current) =>
      current.map((option, i) => (i === index ? { ...option, ...change } : option)),
    );

  async function save() {
    await saveModifierGroup(ctx.db, scopeOf(ctx), {
      ...(group && { id: group.id, sortOrder: group.sortOrder }),
      name: name.trim(),
      minSelect: min,
      maxSelect: max,
      modifiers: parsed.map((option) => ({
        ...(option.id && { id: option.id }),
        name: option.name.trim(),
        price: option.amount ?? 0,
        per: option.perLine ? "line" : "unit",
      })),
    });
    onDone();
  }

  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>{group ? group.name : t("menu.addModifierGroup")}</Text>
      <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Field
          label={t("settings.name")}
          value={name}
          onChangeText={setName}
          returnKeyType="done"
        />
        <View style={styles.pair}>
          <View style={styles.half}>
            <Field
              label={t("menu.minSelect")}
              value={minSelect}
              onChangeText={(text) => setMinSelect(text.replace(/\D/g, ""))}
              keyboardType="number-pad"
            />
          </View>
          <View style={styles.half}>
            <Field
              label={t("menu.maxSelect")}
              value={maxSelect}
              onChangeText={(text) => setMaxSelect(text.replace(/\D/g, ""))}
              keyboardType="number-pad"
            />
          </View>
        </View>
        {options.map((option, index) => (
          <View key={option.id ?? `new-${index}`} style={styles.option}>
            <View style={styles.optionName}>
              <Field
                label={t("settings.name")}
                value={option.name}
                onChangeText={(text) => update(index, { name: text })}
              />
            </View>
            <View style={styles.optionPrice}>
              <Field
                label={t("menu.price")}
                value={option.price}
                onChangeText={(text) => update(index, { price: text })}
                keyboardType="numbers-and-punctuation"
              />
            </View>
            <View style={styles.perLine}>
              <Text style={shared.label}>{t("menu.perLine")}</Text>
              <Toggle value={option.perLine} onChange={(perLine) => update(index, { perLine })} />
            </View>
            <Button
              label="✕"
              variant="ghost"
              onPress={() => setOptions((current) => current.filter((_, i) => i !== index))}
            />
          </View>
        ))}
        <Button
          label={t("menu.addModifier")}
          variant="secondary"
          onPress={() =>
            setOptions((current) => [...current, { name: "", price: "0", perLine: false }])
          }
        />
      </SheetScrollView>
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onCancel}
          style={styles.action}
        />
        <Button label={t("settings.save")} disabled={!valid} onPress={save} style={styles.action} />
      </View>
      {group ? (
        <Button
          label={t("menu.archive")}
          variant="dangerGhost"
          onPress={async () => {
            await archive(ctx.db, scopeOf(ctx), schema.modifierGroups, [group.id]);
            onDone();
          }}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingBottom: space.md },
  pair: { flexDirection: "row", gap: space.md },
  half: { flex: 1 },
  option: { flexDirection: "row", alignItems: "flex-end", gap: space.sm, flexWrap: "wrap" },
  optionName: { flex: 2, minWidth: 140 },
  optionPrice: { flex: 1, minWidth: 90 },
  perLine: { alignItems: "center", gap: 2 },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});
