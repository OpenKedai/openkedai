import { useState } from "react";
import { View } from "react-native";
import { type ScanOutput, TERMINATORS, type Terminator } from "../pos/key-scanner";
import {
  AFFIX_MAX,
  type DeviceScanner,
  GAP_CHOICES,
  idleFor,
  saveScanner,
} from "../pos/scanner-settings";
import { KEYS_AVAILABLE } from "../register/key-source";
import { useDeviceScanner, useKeyScanner } from "../register/use-key-scanner";
import { useReadyPos } from "../state/pos-provider";
import { Field, Segmented, ToggleRow, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * This device's keyboard barcode scanner (M15 Part 3): on or off, how codes end, the gap between
 * keys, a prefix and suffix to strip, and a line that shows the last thing read, with its timing.
 */
export function ScannerSettings() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx } = useReadyPos();
  const [settings, setSettings] = useDeviceScanner();
  const [last, setLast] = useState<ScanOutput | null>(null);
  useKeyScanner(settings, setLast);
  if (!settings) return null;

  const change = (patch: Partial<DeviceScanner>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    void saveScanner(ctx, next);
  };

  return (
    <View style={styles.panel} testID="scanner-settings">
      <Text style={styles.title}>{t("settings.scanner")}</Text>
      <Text style={shared.subtitle}>{t("scanner.intro")}</Text>
      {!KEYS_AVAILABLE ? <Text style={shared.error}>{t("scanner.unavailable")}</Text> : null}
      <ToggleRow
        label={t("scanner.enabled")}
        value={settings.enabled}
        onChange={(enabled) => change({ enabled })}
        testID="scanner-enabled"
      />
      {settings.enabled ? (
        <>
          <View style={styles.test} testID="scanner-test">
            <Text style={styles.testTitle}>{t("scanner.test")}</Text>
            <Text style={shared.subtitle}>{t("scanner.testHint")}</Text>
            <LastRead last={last} />
          </View>
          <Text style={shared.label}>{t("scanner.terminator")}</Text>
          <Segmented<Terminator>
            options={TERMINATORS.map((value) => ({
              value,
              label: t(`scanner.terminator.${value}`),
            }))}
            value={settings.terminator}
            onChange={(terminator) => change({ terminator })}
            testID="scanner-terminator"
          />
          <Text style={shared.label}>{t("scanner.speed")}</Text>
          <Segmented<string>
            options={GAP_CHOICES.map((ms) => ({
              value: String(ms),
              label: t("scanner.speed.value", { ms: String(ms) }),
            }))}
            value={String(settings.maxGapMs)}
            onChange={(value) => {
              const maxGapMs = Number(value);
              change({ maxGapMs, idleMs: idleFor(maxGapMs) });
            }}
            testID="scanner-speed"
          />
          <Text style={styles.hint}>{t("scanner.speedHint")}</Text>
          <View style={styles.affixes}>
            <View style={styles.affix}>
              <Field
                label={t("scanner.prefix")}
                value={settings.prefix}
                onChangeText={(prefix) => change({ prefix })}
                maxLength={AFFIX_MAX}
                autoCapitalize="none"
                autoCorrect={false}
                testID="scanner-prefix"
              />
            </View>
            <View style={styles.affix}>
              <Field
                label={t("scanner.suffix")}
                value={settings.suffix}
                onChangeText={(suffix) => change({ suffix })}
                maxLength={AFFIX_MAX}
                autoCapitalize="none"
                autoCorrect={false}
                testID="scanner-suffix"
              />
            </View>
          </View>
          <Text style={styles.hint}>{t("scanner.affixHint")}</Text>
        </>
      ) : null}
    </View>
  );
}

function LastRead({ last }: { last: ScanOutput | null }) {
  const styles = useStyles();
  const { t } = useReadyPos();
  if (!last) {
    return (
      <Text style={styles.last} testID="scanner-last">
        {t("scanner.waiting")}
      </Text>
    );
  }
  const read =
    last.kind === "scan"
      ? t("scanner.lastScan", { code: last.code })
      : last.kind === "typed"
        ? t("scanner.lastTyped", { text: last.text })
        : t("scanner.lastDropped", { text: last.text });
  return (
    <View accessibilityLiveRegion="polite">
      <Text style={[styles.last, last.kind === "scan" && styles.read]} testID="scanner-last">
        {read}
      </Text>
      <Text style={styles.hint}>
        {t("scanner.timing", {
          keys: String(last.stats.keys),
          ms: String(Math.round(last.stats.durationMs)),
          gap: String(Math.round(last.stats.largestGapMs)),
        })}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.sm },
  title: { fontSize: font.large, fontWeight: "700", color: c.text },
  hint: { fontSize: font.small, color: c.textMuted },
  test: {
    gap: space.xs,
    padding: space.md,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    backgroundColor: c.surface,
  },
  testTitle: { fontSize: font.body, fontWeight: "700", color: c.text },
  last: { fontSize: font.body, color: c.textMuted },
  read: { color: c.text, fontWeight: "700" },
  affixes: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  affix: { flexGrow: 1, flexBasis: 200 },
}));
