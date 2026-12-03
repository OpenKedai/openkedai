import { formatStock, type MeasureUnit } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { useState } from "react";
import { View } from "react-native";
import type { StockForm } from "../pos/product-stock";
import { foldText } from "../pos/search";
import { parentChoices } from "../pos/variants";
import { useReadyPos } from "../state/pos-provider";
import { Chip, Field, ToggleRow, useShared } from "../ui/components";
import { Text } from "../ui/text";
import { font, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";

/**
 * The product form's stock and variant fields (ADR 0040), shown only on a till that shows stock:
 * Track stock (with "How many do you have now?" when switched on, for staff who may count), the
 * item's on hand, the low-stock level, and Variant of with its label.
 */
export function StockFields({
  product,
  unit,
  form,
  onChange,
  onHand,
  mayCount,
  errors,
}: {
  product: Product | null;
  unit: MeasureUnit | null;
  form: StockForm;
  onChange: (form: StockForm) => void;
  /** The saved item's level, when it tracks stock. */
  onHand: number | null;
  mayCount: boolean;
  errors: { count?: boolean; low?: boolean; label?: boolean };
}) {
  const styles = useStyles();
  const shared = useShared();
  const { t, catalog } = useReadyPos();
  const [find, setFind] = useState("");
  const offered = parentChoices(catalog.products, product);
  const hasVariants = product !== null && catalog.products.some((p) => p.parentId === product.id);
  const words = foldText(find).split(" ").filter(Boolean);
  const matches = offered
    .filter((candidate) => words.every((word) => foldText(candidate.name).includes(word)))
    .slice(0, 8);
  const parent = catalog.products.find((candidate) => candidate.id === form.parentId) ?? null;
  const set = (change: Partial<StockForm>) => onChange({ ...form, ...change });
  const asksCount = form.trackStock && !product?.trackStock && mayCount && !hasVariants;

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{t("product.stock")}</Text>
      <ToggleRow
        label={t("product.trackStock")}
        value={form.trackStock}
        onChange={(trackStock) => set({ trackStock })}
        testID="product-track-stock"
      />
      <Text style={styles.hint}>{t("product.trackStockHint")}</Text>
      {product?.trackStock && onHand !== null ? (
        <Text style={shared.subtitle} testID="product-on-hand">
          {t("product.onHand", { quantity: formatStock(onHand, product.unit) })}
        </Text>
      ) : null}
      {asksCount ? (
        <Field
          label={unit ? t("product.countNowIn", { unit }) : t("product.countNow")}
          value={form.countText}
          onChangeText={(countText) => set({ countText })}
          keyboardType="decimal-pad"
          error={errors.count ? t("product.quantityError") : null}
          testID="product-count-now"
        />
      ) : null}
      {asksCount ? <Text style={styles.hint}>{t("product.countNowHint")}</Text> : null}
      {form.trackStock ? (
        <Field
          label={unit ? t("product.lowStockIn", { unit }) : t("product.lowStock")}
          value={form.lowText}
          onChangeText={(lowText) => set({ lowText })}
          keyboardType="decimal-pad"
          error={errors.low ? t("product.quantityError") : null}
          testID="product-low-stock"
        />
      ) : null}
      {form.trackStock ? <Text style={styles.hint}>{t("product.lowStockHint")}</Text> : null}

      <Text style={shared.label}>{t("product.variantOf")}</Text>
      {hasVariants ? (
        <Text style={styles.hint}>{t("product.hasVariantsNote")}</Text>
      ) : (
        <>
          <View style={styles.chips}>
            <Chip
              label={t("product.notVariant")}
              selected={form.parentId === null}
              onPress={() => set({ parentId: null })}
            />
            {parent ? <Chip label={parent.name} selected onPress={() => undefined} /> : null}
          </View>
          <Field
            label={t("register.search")}
            value={find}
            onChangeText={setFind}
            autoCorrect={false}
            testID="product-parent-find"
          />
          {find.trim() !== "" ? (
            <View style={styles.chips}>
              {matches.map((candidate) => (
                <Chip
                  key={candidate.id}
                  label={candidate.name}
                  selected={candidate.id === form.parentId}
                  onPress={() => {
                    set({ parentId: candidate.id });
                    setFind("");
                  }}
                />
              ))}
            </View>
          ) : null}
          {form.parentId ? (
            <Field
              label={t("product.variantLabel")}
              value={form.variantLabel}
              onChangeText={(variantLabel) => set({ variantLabel })}
              error={errors.label ? t("product.variantLabelNeeded") : null}
              testID="product-variant-label"
            />
          ) : null}
          {form.parentId ? <Text style={styles.hint}>{t("product.variantLabelHint")}</Text> : null}
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  section: {
    gap: space.sm,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  heading: { fontSize: font.large, fontWeight: "700", color: c.text },
  hint: { fontSize: font.small, color: c.textMuted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
}));
