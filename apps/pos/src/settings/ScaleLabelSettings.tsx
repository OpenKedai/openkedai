import { formatMeasure, SCALE_LAYOUTS, SCALE_PREFIXES, type ScaleRule } from "@openkedai/core";
import { useEffect, useState } from "react";
import { View } from "react-native";
import {
  decimalChoices,
  nextScaleRule,
  ScaleRulesError,
  saveScaleRules,
  tryScaleCode,
  withEmbedded,
} from "../pos/scale-settings";
import { useReadyPos } from "../state/pos-provider";
import { Button, Chip, Field, Segmented, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * The outlet's scale label rules (ADR 0039), for owners and managers: which starts (20 to 29)
 * the shop's scales print, whether each carries a price or a weight, its layout and decimals,
 * and a field to try a code. Each change applies at once and goes to the hub with the shop.
 */
export function ScaleLabelSettings() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, money, register, reloadCatalog, syncNow } = useReadyPos();
  const [rules, setRules] = useState<readonly ScaleRule[]>(register.scaleRules);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  useEffect(() => setRules(register.scaleRules), [register.scaleRules]);

  const apply = async (next: readonly ScaleRule[]) => {
    setRules(next);
    try {
      await saveScaleRules(ctx, next);
      setError(null);
      syncNow();
      await reloadCatalog();
    } catch (caught) {
      setRules(rules);
      setError(
        caught instanceof ScaleRulesError && caught.problem === "duplicatePrefix"
          ? t("scale.error.duplicatePrefix")
          : t("scale.error.other"),
      );
    }
  };
  const change = (index: number, rule: ScaleRule) =>
    void apply(rules.map((current, at) => (at === index ? rule : current)));
  const added = nextScaleRule(rules);
  const label = code.trim() === "" ? undefined : tryScaleCode(code, rules);

  return (
    <View style={styles.panel} testID="scale-settings">
      <Text style={styles.title}>{t("scale.title")}</Text>
      <Text style={shared.subtitle}>{t("scale.help")}</Text>
      {rules.length === 0 ? <Text style={shared.muted}>{t("scale.empty")}</Text> : null}
      {rules.map((rule, index) => (
        <View key={rule.prefix} style={styles.rule} testID={`scale-rule-${rule.prefix}`}>
          <Text style={shared.label}>{t("scale.prefix")}</Text>
          <View style={styles.chips}>
            {SCALE_PREFIXES.map((prefix) => (
              <Chip
                key={prefix}
                label={prefix}
                selected={rule.prefix === prefix}
                onPress={() => change(index, { ...rule, prefix })}
              />
            ))}
          </View>
          <Text style={shared.label}>{t("scale.embedded")}</Text>
          <Segmented<ScaleRule["embedded"]>
            options={[
              { value: "price", label: t("scale.price") },
              { value: "weight", label: t("scale.weight") },
            ]}
            value={rule.embedded}
            onChange={(embedded) => change(index, withEmbedded(rule, embedded))}
            testID={`scale-embedded-${rule.prefix}`}
          />
          <Text style={shared.label}>{t("scale.layout")}</Text>
          <View style={styles.chips}>
            {SCALE_LAYOUTS.map((layout) => (
              <Chip
                key={layout}
                label={layout}
                selected={rule.layout === layout}
                onPress={() => change(index, { ...rule, layout })}
              />
            ))}
          </View>
          <Text style={styles.hint}>{t("scale.layoutHelp")}</Text>
          <Text style={shared.label}>{t("scale.decimals")}</Text>
          <Segmented<string>
            options={decimalChoices(rule.embedded).map((count) => ({
              value: String(count),
              label: String(count),
            }))}
            value={String(rule.decimals)}
            onChange={(count) => change(index, { ...rule, decimals: Number(count) })}
          />
          <Button
            label={t("scale.remove")}
            variant="dangerGhost"
            size="small"
            onPress={() => void apply(rules.filter((_, at) => at !== index))}
          />
        </View>
      ))}
      {error ? <Text style={shared.error}>{error}</Text> : null}
      {added ? (
        <Button
          label={t("scale.add")}
          variant="secondary"
          onPress={() => void apply([...rules, added])}
          testID="scale-add"
        />
      ) : null}
      {rules.length > 0 ? (
        <View style={styles.test}>
          <Field
            label={t("scale.test")}
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            maxLength={13}
            testID="scale-test"
          />
          {label === undefined ? null : (
            <Text style={styles.reads} testID="scale-test-result">
              {label
                ? t("scale.reads", {
                    item: label.itemCode,
                    value:
                      label.embedded === "price"
                        ? money(label.price)
                        : formatMeasure(label.quantity),
                  })
                : t("scale.readsNothing")}
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.sm, marginTop: space.lg },
  title: { fontSize: font.large, fontWeight: "700", color: c.text },
  rule: {
    gap: space.sm,
    padding: space.md,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    backgroundColor: c.surface,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  hint: { fontSize: font.small, color: c.textMuted },
  test: { gap: space.xs },
  reads: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
}));
