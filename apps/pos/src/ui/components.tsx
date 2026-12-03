import type { ReactNode, Ref } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type ScrollViewProps,
  type TextInputProps,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Tap } from "./Tap";
import { Text, TextInput, type TextInputRef } from "./text";
import { font, radius, space, touch, touchSmall } from "./theme";
import { makeStyles, useColors } from "./use-theme";

// The sheet lives in its own file (its motion and gestures); screens import it from here.
export { Sheet, SheetScrollView } from "./Sheet";
export { Toggle, ToggleRow } from "./Toggle";

type ButtonProps = {
  label: string;
  onPress: () => void;
  /**
   * `dangerGhost`: red text without a fill, for Archive or Delete under a form's buttons.
   * `dangerSecondary`: red text on a plain button, for the first step of something that can't be
   * undone (Void item, which then asks for a reason and turns into a red button).
   */
  variant?: "primary" | "secondary" | "danger" | "ghost" | "dangerGhost" | "dangerSecondary";
  /** `small` for toolbars on phones. */
  size?: "normal" | "small";
  disabled?: boolean;
  style?: ViewStyle;
  /** For a symbol as the label (the steppers' − and +), drawn larger than words. */
  labelStyle?: TextStyle;
  testID?: string;
};

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "normal",
  disabled,
  style,
  labelStyle,
  testID,
}: ButtonProps) {
  const styles = useShared();
  const buttonVariants = useButtonVariants();
  const strong = variant === "primary" || variant === "danger";
  return (
    <Tap
      accessibilityRole="button"
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      onFill={strong && !disabled}
      style={[
        styles.button,
        buttonVariants[variant],
        size === "small" && styles.buttonSmall,
        // A faded amber looked like another colour: filled buttons go grey when they can't be used.
        disabled && (strong ? styles.disabledStrong : styles.disabled),
        style,
      ]}
    >
      <Text
        style={[
          styles.buttonLabel,
          size === "small" && styles.buttonLabelSmall,
          strong
            ? disabled
              ? styles.onDisabled
              : variant === "danger"
                ? styles.onDangerFill
                : styles.onStrong
            : null,
          (variant === "dangerGhost" || variant === "dangerSecondary") && styles.onDangerGhost,
          labelStyle,
        ]}
      >
        {label}
      </Text>
    </Tap>
  );
}

const useButtonVariants = makeStyles((c) => ({
  primary: { backgroundColor: c.primary },
  secondary: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.control },
  danger: { backgroundColor: c.dangerFill },
  ghost: { backgroundColor: "transparent" },
  dangerGhost: { backgroundColor: "transparent" },
  dangerSecondary: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.control },
}));

/**
 * A labelled text field. A number field selects its text when tapped, so typing replaces it. For
 * a form's keyboard flow, give each field `returnKeyType="next"` and `onSubmitEditing` focusing
 * the next one through its `ref`, and the last `returnKeyType="done"` submitting the form.
 */
export function Field({
  label,
  error,
  ...input
}: TextInputProps & {
  label: string;
  error?: string | null;
  ref?: Ref<TextInputRef>;
}) {
  const styles = useShared();
  const c = useColors();
  const numeric = input.keyboardType === "decimal-pad" || input.keyboardType === "number-pad";
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={c.textMuted}
        style={styles.input}
        selectTextOnFocus={numeric && !input.secureTextEntry}
        {...input}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/** A row of mutually exclusive options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  testID,
  fit = "equal",
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Each option gets `<testID>-<value>`. */
  testID?: string;
  /**
   * `equal`: segments share the width equally, shrinking a long label. `labels`: each segment is
   * as wide as its label, every label at full size, wrapping to another row if they don't fit
   * (for many options, like the Settings tabs).
   */
  fit?: "equal" | "labels";
}) {
  const styles = useShared();
  const byLabel = fit === "labels";
  return (
    <View style={[styles.segmented, byLabel && styles.segmentedWrap]}>
      {options.map((option) => (
        <Tap
          key={option.value}
          accessibilityRole="button"
          accessibilityState={{ selected: option.value === value }}
          onPress={() => onChange(option.value)}
          testID={testID && `${testID}-${option.value}`}
          style={[
            styles.segment,
            byLabel ? styles.segmentByLabel : styles.segmentEqual,
            option.value === value && styles.segmentActive,
          ]}
        >
          {/* Equal segments: shrink a long label rather than break a word. */}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit={!byLabel}
            minimumFontScale={0.75}
            style={[styles.segmentLabel, option.value === value && styles.segmentLabelActive]}
          >
            {option.label}
          </Text>
        </Tap>
      ))}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
}) {
  const styles = useShared();
  return (
    <Tap
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</Text>
    </Tap>
  );
}

/**
 * The space after a screen's content at the bottom edge: `base` plus the home indicator's (iOS)
 * or the navigation bar's (Android) height. Give it to the scroll view that reaches the bottom,
 * so its content runs under the indicator like native apps' and the last item still scrolls clear.
 */
export function useBottomSpace(base: number = space.lg) {
  const { bottom } = useSafeAreaInsets();
  return { paddingBottom: base + bottom };
}

/** A screen's main scroll view, reaching the bottom edge: its content ends clear of the indicator. */
export function PageScrollView({ contentContainerStyle, ...props }: ScrollViewProps) {
  const bottomSpace = useBottomSpace();
  return <ScrollView contentContainerStyle={[contentContainerStyle, bottomSpace]} {...props} />;
}

/**
 * A screen, inside the top and side safe areas. Not the bottom one: content runs to the bottom
 * edge, and the scroll view or bar there makes room for the home indicator (`useBottomSpace`).
 */
export function Screen({ children, scroll = false }: { children: ReactNode; scroll?: boolean }) {
  const styles = useShared();
  const bottomSpace = useBottomSpace();
  const content = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.scrollContent, bottomSpace]}
      keyboardShouldPersistTaps="handled"
      // iOS: let the page scroll its buttons above the keyboard (Start on the setup screen).
      automaticallyAdjustKeyboardInsets
    >
      {children}
    </ScrollView>
  ) : (
    children
  );
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* Edge-to-edge Android doesn't resize the window for the keyboard, so shrink the page
          instead; its scroll views then reach the fields and buttons under the keyboard. */}
      {Platform.OS === "android" ? (
        <KeyboardAvoidingView behavior="padding" style={styles.screen}>
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

export function Loading() {
  const styles = useShared();
  const c = useColors();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={c.primary} size="large" />
    </View>
  );
}

export function Row({
  label,
  value,
  strong,
  muted,
}: {
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
}) {
  const styles = useShared();
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, strong && styles.strong, muted && styles.muted]}>{label}</Text>
      <Text style={[styles.rowValue, strong && styles.strong, muted && styles.muted]}>{value}</Text>
    </View>
  );
}

export const useShared = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: c.background },
  scrollContent: { padding: space.lg, gap: space.md },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  button: {
    minHeight: touch,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonSmall: { minHeight: touchSmall, paddingHorizontal: space.sm },
  buttonLabel: { fontSize: font.body, fontWeight: "600", color: c.text },
  buttonLabelSmall: { fontSize: font.small },
  onStrong: { color: c.primaryText },
  onDangerFill: { color: c.onDanger },
  onDangerGhost: { color: c.danger },
  disabled: { opacity: 0.4 },
  disabledStrong: { backgroundColor: c.surfaceMuted },
  onDisabled: { color: c.textMuted },
  field: { gap: space.xs },
  label: { fontSize: font.small, color: c.textMuted, fontWeight: "600" },
  input: {
    minHeight: touch,
    borderWidth: 1,
    borderColor: c.control,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    fontSize: font.body,
    color: c.text,
    backgroundColor: c.surface,
  },
  error: { fontSize: font.small, color: c.danger },
  segmented: {
    flexDirection: "row",
    backgroundColor: c.surfaceMuted,
    borderRadius: radius.md,
    padding: 3,
  },
  segment: {
    minHeight: touch - 6,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.sm,
  },
  segmentedWrap: { flexWrap: "wrap" },
  segmentEqual: { flex: 1 },
  segmentByLabel: { flexGrow: 1, flexShrink: 0 },
  segmentActive: { backgroundColor: c.selected },
  segmentLabel: { fontSize: font.body, color: c.textMuted, fontWeight: "600" },
  segmentLabelActive: { color: c.text },
  chip: {
    minHeight: touchSmall,
    paddingHorizontal: space.md,
    borderRadius: touchSmall / 2,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
    justifyContent: "center",
  },
  chipSelected: { backgroundColor: c.primarySoft, borderColor: c.primary },
  chipLabel: { fontSize: font.body, color: c.text },
  chipLabelSelected: { color: c.primary, fontWeight: "600" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: space.md, paddingVertical: 2 },
  rowLabel: { fontSize: font.body, color: c.text, flexShrink: 1 },
  rowValue: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  strong: { fontWeight: "700", fontSize: font.large },
  muted: { color: c.textMuted },
  title: { fontSize: font.title, fontWeight: "700", color: c.text },
  subtitle: { fontSize: font.body, color: c.textMuted },
}));
