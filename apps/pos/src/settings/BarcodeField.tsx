import { useState } from "react";
import { View } from "react-native";
import { NoSegmentError } from "../pos/generated-codes";
import { withTypedCode } from "../pos/product-codes";
import { usePos } from "../state/pos-provider";
import { Button, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text, TextInput } from "../ui/text";
import { font, radius, space, touch, touchSmall } from "../ui/theme";
import { makeStyles, useColors } from "../ui/use-theme";

/**
 * A product's barcodes (ADR 0038): each as a chip that removes it, and a field that adds one. A
 * code is normalised as it is added (a UPC-A shows as its 13-digit EAN-13); a bad one says why.
 * A USB scanner typing into the field and pressing Enter adds its code. The field's text is the
 * form's (`text`), so Save can add a code typed but not added yet. With `onGenerate` (owners and
 * managers), Generate adds a shop-made code from this device's segment (ADR 0042).
 */
export function BarcodeField({
  codes,
  onChange,
  text,
  onText,
  error,
  onGenerate,
}: {
  codes: string[];
  onChange: (codes: string[]) => void;
  text: string;
  onText: (text: string) => void;
  /** A problem found on saving (a code another item has, a bad code), shown under the field. */
  error?: string | null;
  /** The next code this device may give an item, past the codes in the form. */
  onGenerate?: (taken: string[]) => Promise<string>;
}) {
  const styles = useStyles();
  const c = useColors();
  const shared = useShared();
  const { t } = usePos();
  const [problem, setProblem] = useState<string | null>(null);

  const add = () => {
    if (text.trim() === "") return;
    const added = withTypedCode(codes, text);
    if (!added.ok) {
      setProblem(t(`product.barcode.invalid.${added.reason}`, { code: text.trim() }));
      return;
    }
    onChange(added.codes);
    onText("");
    setProblem(null);
  };

  const generate = async () => {
    try {
      const code = await onGenerate?.(codes);
      if (code) onChange([...codes, code]);
      setProblem(null);
    } catch (caught) {
      setProblem(
        caught instanceof NoSegmentError ? t("product.barcode.noSegment") : String(caught),
      );
    }
  };

  return (
    <View style={styles.field}>
      <Text style={shared.label}>{t("product.barcodes")}</Text>
      {codes.length > 0 ? (
        <View style={styles.chips}>
          {codes.map((code) => (
            <Tap
              key={code}
              accessibilityRole="button"
              accessibilityLabel={t("product.removeBarcode", { code })}
              onPress={() => onChange(codes.filter((c) => c !== code))}
              style={styles.chip}
              testID={`barcode-${code}`}
            >
              <Text style={styles.code}>{code}</Text>
              <Text style={styles.remove}>×</Text>
            </Tap>
          ))}
        </View>
      ) : null}
      <View style={styles.row}>
        <TextInput
          value={text}
          onChangeText={(next) => {
            onText(next);
            setProblem(null);
          }}
          placeholder={t("product.barcodePlaceholder")}
          placeholderTextColor={c.textMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={add}
          style={[shared.input, styles.input]}
          testID="barcode-input"
        />
        <Button
          label={t("product.addBarcode")}
          variant="secondary"
          onPress={add}
          disabled={text.trim() === ""}
          testID="barcode-add"
        />
        {onGenerate ? (
          <Button
            label={t("product.barcode.generate")}
            variant="secondary"
            onPress={() => void generate()}
            testID="barcode-generate"
          />
        ) : null}
      </View>
      {problem || error ? <Text style={shared.error}>{problem ?? error}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  field: { gap: space.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    minHeight: touchSmall,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingLeft: space.md,
    paddingRight: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  code: { fontSize: font.body, color: c.text, fontVariant: ["tabular-nums"] },
  remove: { fontSize: font.large, color: c.textMuted, paddingHorizontal: space.xs },
  row: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  input: { flex: 1, minWidth: 0, minHeight: touch },
}));
