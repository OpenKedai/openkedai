import { LOCALE_NAMES, LOCALES } from "@openkedai/i18n";
import { StyleSheet, View } from "react-native";
import { usePos } from "../state/pos-provider";
import { Chip } from "./components";
import { space } from "./theme";

/**
 * The device's screen language, switched at once (ADR 0021). Each language is
 * named in itself, so anyone can find theirs whatever is showing.
 */
export function LanguagePicker() {
  const { locale, setLocale } = usePos();
  return (
    <View style={styles.row} testID="language-picker">
      {LOCALES.map((option) => (
        <Chip
          key={option}
          label={LOCALE_NAMES[option]}
          selected={option === locale}
          onPress={() => void setLocale(option)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "center" },
});
