import { type Money, newProductDefaults, sen, taxCodeName } from "@openkedai/core";
import type { Product } from "@openkedai/db";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { MAX_ENTERED_PRICE, mayEnterPrice, readEnteredPrice } from "../pos/price-entry";
import { amountText } from "../settings/amount-text";
import { useReadyPos } from "../state/pos-provider";
import { Button, Chip, Field, Sheet, SheetScrollView, useShared } from "../ui/components";
import { haptic } from "../ui/haptics";
import { Text } from "../ui/text";
import { space } from "../ui/theme";
import type { PriceRequest } from "./use-retail-register";

export type CustomChoice = { name: string; amount: Money; taxCode: string };

/**
 * A price keyed in at the till (ADR 0038): an open-price item's, or a custom amount with an
 * optional description and its SST code. Staff below the outlet's role see why they can't.
 */
export function PriceSheet({
  request,
  onClose,
  onProduct,
  onCustom,
}: {
  request: PriceRequest | null;
  onClose: () => void;
  onProduct: (product: Product, price: Money) => void;
  onCustom: (choice: CustomChoice) => void;
}) {
  const shared = useShared();
  const { t, ctx, money, staff, register, locale } = useReadyPos();
  const { minorUnits } = ctx.pack.currency;
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [taxCode, setTaxCode] = useState(newProductDefaults(ctx.pack, register.mode).taxCode);
  const product = request?.kind === "product" ? request.product : null;

  // Start afresh each time, with an open-price item's suggested price filled in.
  useEffect(() => {
    if (!request) return;
    setText(product && product.price > 0 ? amountText(product.price, minorUnits) : "");
    setName("");
    setTaxCode(newProductDefaults(ctx.pack, register.mode).taxCode);
  }, [request, product, minorUnits, ctx.pack, register.mode]);

  if (!request) return null;
  const allowed = mayEnterPrice(register, staff);
  const entered = readEnteredPrice(text, minorUnits);
  const amount = entered.kind === "ok" ? entered.amount : null;
  const problem =
    entered.kind === "invalid"
      ? t("register.priceRequired")
      : entered.kind === "tooHigh"
        ? t("register.priceTooHigh", { amount: money(sen(MAX_ENTERED_PRICE)) })
        : null;

  const add = () => {
    if (amount === null || !allowed) return;
    haptic.tick();
    if (product) onProduct(product, amount);
    else onCustom({ name, amount, taxCode });
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text style={shared.title}>{product ? product.name : t("register.customAmount")}</Text>
      {allowed ? (
        <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Field
            label={t("register.enterPrice")}
            value={text}
            onChangeText={setText}
            keyboardType="decimal-pad"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={add}
            error={problem}
            testID="price-amount"
          />
          {product ? null : (
            <>
              <Field
                label={t("register.customAmountName")}
                value={name}
                onChangeText={setName}
                maxLength={100}
                returnKeyType="done"
                onSubmitEditing={add}
                testID="custom-name"
              />
              <Text style={shared.label}>{t("menu.taxCode")}</Text>
              <View style={styles.chips}>
                {ctx.pack.taxCodes.map((code) => (
                  <Chip
                    key={code.code}
                    label={`${code.code} · ${taxCodeName(code, locale)}`}
                    selected={taxCode === code.code}
                    onPress={() => setTaxCode(code.code)}
                  />
                ))}
              </View>
            </>
          )}
        </SheetScrollView>
      ) : (
        <Text style={shared.error} testID="price-not-allowed">
          {t("register.priceNotAllowed")}
        </Text>
      )}
      <View style={styles.actions}>
        <Button
          label={t(allowed ? "common.cancel" : "common.close")}
          variant="secondary"
          onPress={onClose}
          style={styles.action}
        />
        {allowed ? (
          <Button
            label={
              amount === null
                ? t("register.enterPrice")
                : t("register.addPrice", { amount: money(amount) })
            }
            disabled={amount === null}
            onPress={add}
            style={styles.action}
            testID="price-add"
          />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingBottom: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});
