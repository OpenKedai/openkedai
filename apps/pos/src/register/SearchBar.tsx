import { type ReactNode, useState } from "react";
import { Platform, type TextStyle, View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Tap } from "../ui/Tap";
import { Text, TextInput } from "../ui/text";
import { font, radius, space, touch } from "../ui/theme";
import { makeStyles, useColors } from "../ui/use-theme";

/**
 * "Search or scan": names, SKUs and barcodes. Sending an exact code adds its item (a USB scanner
 * typing into the field sends with Enter). `trailing` sits beside it (Custom amount).
 */
export function SearchBar({
  query,
  onQuery,
  onSubmit,
  onClose,
  trailing,
  autoFocus = false,
  placeholder,
  testID = "register-search",
}: {
  query: string;
  onQuery: (query: string) => void;
  onSubmit: () => void;
  /** The restaurant register's search closes; the retail register's stays. */
  onClose?: () => void;
  trailing?: ReactNode;
  autoFocus?: boolean;
  /** "Search or scan" unless given. */
  placeholder?: string;
  testID?: string;
}) {
  const styles = useStyles();
  const c = useColors();
  const { t } = usePos();
  const clearable = query !== "" || onClose;
  // The field's border shows focus: on the web the input's own ring would sit inside it.
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.bar}>
      <View style={[styles.field, focused && styles.fieldFocused]}>
        <SearchIcon />
        <TextInput
          value={query}
          onChangeText={onQuery}
          onSubmitEditing={onSubmit}
          placeholder={placeholder ?? t("register.searchOrScan")}
          placeholderTextColor={c.textMuted}
          accessibilityLabel={t("register.search")}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          returnKeyType="search"
          submitBehavior="submit"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, NO_RING]}
          testID={testID}
        />
        {clearable ? (
          <Tap
            accessibilityRole="button"
            accessibilityLabel={t("register.searchClear")}
            onPress={() => (query !== "" ? onQuery("") : onClose?.())}
            style={styles.clear}
            testID="register-search-clear"
          >
            <Text style={styles.clearText}>×</Text>
          </Tap>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

/** A magnifying glass drawn with views: the app has no icon font. */
export function SearchIcon({ color }: { color?: string }) {
  const styles = useStyles();
  const c = useColors();
  const tint = color ?? c.textMuted;
  return (
    <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no">
      <View style={[styles.lens, { borderColor: tint }]} />
      <View style={[styles.handle, { backgroundColor: tint }]} />
    </View>
  );
}

// Chrome draws an "auto" outline whatever its width, so the style itself goes (web only; the
// type knows only native values).
const NO_RING = Platform.OS === "web" ? ({ outlineStyle: "none" } as unknown as TextStyle) : null;

const useStyles = makeStyles((c) => ({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
  },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minHeight: touch,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radius.md,
    backgroundColor: c.surface,
    paddingLeft: space.md,
    minWidth: 0,
  },
  fieldFocused: { borderColor: c.primary },
  icon: { width: 18, height: 18, marginRight: space.sm },
  lens: {
    position: "absolute",
    top: 0,
    left: 0,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
  },
  handle: {
    position: "absolute",
    top: 13,
    left: 10,
    width: 7,
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: "45deg" }],
  },
  // minWidth 0: a web input is as wide as its text box by default, past the field on a phone.
  input: { flex: 1, minWidth: 0, minHeight: touch, fontSize: font.body, color: c.text },
  clear: { width: touch, minHeight: touch, alignItems: "center", justifyContent: "center" },
  clearText: { fontSize: font.title, color: c.textMuted },
}));
