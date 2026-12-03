import { newProductDefaults, parseMoney, SKU_MAX_LENGTH, taxCodeName } from "@openkedai/core";
import { archive, findCodeConflicts, type Product, saveProduct, schema } from "@openkedai/db";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { scopeOf } from "../pos/context";
import { nextCodeForDevice } from "../pos/generated-codes";
import { withTypedCode } from "../pos/product-codes";
import { measureFormOf, readMeasureForm } from "../pos/product-measure";
import { readStockForm, stockFormOf } from "../pos/product-stock";
import { mayManageStockAs, onHandOf, setStockCount } from "../pos/stock";
import { useReadyPos } from "../state/pos-provider";
import { useAsync } from "../state/use-async";
import {
  Button,
  Chip,
  Field,
  Sheet,
  SheetScrollView,
  ToggleRow,
  useShared,
} from "../ui/components";
import { Text, type TextInputRef } from "../ui/text";
import { space } from "../ui/theme";
import { amountText } from "./amount-text";
import { BarcodeField } from "./BarcodeField";
import { MeasureFields, SoldByField } from "./MeasureFields";
import { StockFields } from "./StockFields";

type Props = {
  product: Product | null;
  onDone: () => void;
  onCancel: () => void;
  /** A code to start a new item with: a scan the register didn't know. */
  barcode?: string;
};

export function ProductForm({ product, onDone, onCancel, barcode }: Props) {
  const shared = useShared();
  const { t, ctx, catalog, register, locale, staff, stock } = useReadyPos();
  const router = useRouter();
  const { minorUnits } = ctx.pack.currency;
  // A new item starts as the register's kind would have it (ADR 0038): a shop's skips the
  // kitchen and service charge, with the pack's retail tax code.
  const defaults = newProductDefaults(ctx.pack, register.mode);
  const [name, setName] = useState(product?.name ?? "");
  const [price, setPrice] = useState(
    product && !(product.openPrice && product.price === 0)
      ? amountText(product.price, minorUnits)
      : "",
  );
  const [sku, setSku] = useState(product?.sku ?? "");
  const [codes, setCodes] = useState<string[]>(product?.barcodes ?? (barcode ? [barcode] : []));
  /** A code typed into the barcode field and not added yet: Save adds it. */
  const [codeText, setCodeText] = useState("");
  const [openPrice, setOpenPrice] = useState(product?.openPrice ?? false);
  const [skuError, setSkuError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  /** Sold by, tare and scale code (ADR 0039). */
  const [measure, setMeasure] = useState(() => measureFormOf(product));
  const [scaleCodeError, setScaleCodeError] = useState<string | null>(null);
  const measured = measure.unit !== null;
  const measureRead = readMeasureForm(measure);
  const priceField = useRef<TextInputRef>(null);
  /** Track stock, the count when switched on, low level, Variant of (ADR 0040). */
  const [stockForm, setStockForm] = useState(() => stockFormOf(product));
  const stockRead = readStockForm(stockForm, measure.unit, product?.trackStock ?? false);
  const [stockError, setStockError] = useState<string | null>(null);
  const { value: onHand } = useAsync(
    async () =>
      product?.trackStock ? ((await onHandOf(ctx, [product.id])).get(product.id) ?? 0) : null,
    [ctx, product],
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    product?.categoryId ?? catalog?.categories[0]?.id ?? null,
  );
  const [taxCode, setTaxCode] = useState(product?.taxCode ?? defaults.taxCode);
  const [serviceCharge, setServiceCharge] = useState(
    product?.serviceCharge ?? defaults.serviceCharge,
  );
  const [sendToKitchen, setSendToKitchen] = useState(
    product?.sendToKitchen ?? defaults.sendToKitchen,
  );
  const [groupIds, setGroupIds] = useState<string[]>(product?.modifierGroupIds ?? []);
  // With "Price at sale" the price is a suggestion, and may be left empty.
  // An item sold by weight can't be priced at the sale (ADR 0039).
  const priceAtSale = openPrice && !measured;
  const amount = priceAtSale && price.trim() === "" ? 0 : parseMoney(price, minorUnits);
  const valid =
    name.trim() !== "" &&
    amount !== null &&
    amount >= 0 &&
    measureRead.ok &&
    (!stock.shown || stockRead.ok);

  async function save() {
    if (amount === null || !measureRead.ok) return;
    const { unit, tare, scaleCode } = measureRead;
    const trimmedSku = sku.trim() || null;
    const typed = withTypedCode(codes, codeText);
    if (!typed.ok) {
      setCodeError(t(`product.barcode.invalid.${typed.reason}`, { code: codeText.trim() }));
      return;
    }
    const barcodes = typed.codes;
    setCodes(barcodes);
    setCodeText("");
    // Codes are unique among the shop's active items; the hub checks again (ADR 0038).
    const conflicts = await findCodeConflicts(ctx.db, scopeOf(ctx), {
      ...(product && { productId: product.id }),
      sku: trimmedSku,
      barcodes,
      scaleCode,
    });
    const skuTaken = conflicts.find((conflict) => conflict.kind === "sku");
    const codeTaken = conflicts.find((conflict) => conflict.kind === "barcode");
    setSkuError(
      skuTaken
        ? t("product.sku.taken", { code: skuTaken.code, product: skuTaken.productName })
        : null,
    );
    setCodeError(
      codeTaken
        ? t("product.barcode.taken", { code: codeTaken.code, product: codeTaken.productName })
        : null,
    );
    const scaleTaken = conflicts.find((conflict) => conflict.kind === "scaleCode");
    setScaleCodeError(
      scaleTaken
        ? t("product.scaleCode.taken", { code: scaleTaken.code, product: scaleTaken.productName })
        : null,
    );
    if (conflicts.length > 0) return;
    // Stock fields only on a till that shows stock: an older hub refuses them (ADR 0040).
    const stockFields = stock.shown && stockRead.ok ? stockRead.fields : {};
    const id = await saveProduct(ctx.db, scopeOf(ctx), {
      ...(product && { id: product.id, sortOrder: product.sortOrder }),
      categoryId,
      name: name.trim(),
      price: amount,
      taxCode,
      serviceCharge,
      sendToKitchen,
      modifierGroupIds: groupIds,
      sku: trimmedSku,
      barcodes,
      openPrice: priceAtSale,
      unit,
      tare,
      scaleCode,
      ...stockFields,
    });
    if (stock.shown && stockRead.ok && stockRead.count !== null) {
      try {
        await setStockCount(ctx, staff.id, id, stockRead.count, "product");
      } catch (caught) {
        setStockError(t("common.error", { message: String(caught) }));
        return;
      }
    }
    onDone();
  }

  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>{product ? product.name : t("menu.addProduct")}</Text>
      <SheetScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Field
          label={t("settings.name")}
          value={name}
          onChangeText={setName}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => priceField.current?.focus()}
          testID="product-name"
        />
        <SoldByField unit={measure.unit} onChange={(unit) => setMeasure({ ...measure, unit })} />
        {measured ? null : (
          <ToggleRow
            label={t("product.openPrice")}
            value={openPrice}
            onChange={setOpenPrice}
            testID="product-open-price"
          />
        )}
        {priceAtSale ? <Text style={shared.subtitle}>{t("product.openPriceHint")}</Text> : null}
        <Field
          ref={priceField}
          label={
            measure.unit
              ? t("product.pricePer", { unit: measure.unit })
              : t(openPrice ? "product.suggestedPrice" : "menu.price")
          }
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          returnKeyType="done"
          error={price !== "" && (amount === null || amount < 0) ? t("menu.error.price") : null}
          testID="product-price"
        />
        <Field
          label={t("product.sku")}
          value={sku}
          onChangeText={(text) => {
            setSku(text);
            setSkuError(null);
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={SKU_MAX_LENGTH}
          error={skuError}
          testID="product-sku"
        />
        <BarcodeField
          codes={codes}
          text={codeText}
          onText={(next) => {
            setCodeText(next);
            setCodeError(null);
          }}
          onChange={(next) => {
            setCodes(next);
            setCodeError(null);
          }}
          error={codeError}
          {...(staff.role !== "cashier" && {
            onGenerate: (taken: string[]) => nextCodeForDevice(ctx, staff, taken),
          })}
        />
        <MeasureFields
          form={measure}
          onChange={(next) => {
            setMeasure(next);
            setScaleCodeError(null);
          }}
          tareError={
            !measureRead.ok && measureRead.field === "tare" ? t("product.tare.invalid") : null
          }
          scaleCodeError={
            !measureRead.ok && measureRead.field === "scaleCode"
              ? t("product.scaleCode.invalid")
              : scaleCodeError
          }
        />
        {stock.shown ? (
          <StockFields
            product={product}
            unit={measure.unit}
            form={stockForm}
            onChange={setStockForm}
            onHand={onHand ?? null}
            mayCount={mayManageStockAs({ stockRole: register.stockRole }, staff)}
            errors={stockRead.ok ? {} : { [stockRead.field]: true }}
          />
        ) : null}
        {stockError ? <Text style={shared.error}>{stockError}</Text> : null}
        <Text style={shared.label}>{t("menu.category")}</Text>
        <View style={styles.chips}>
          {catalog?.categories.map((category) => (
            <Chip
              key={category.id}
              label={category.name}
              selected={categoryId === category.id}
              onPress={() => setCategoryId(category.id)}
            />
          ))}
        </View>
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
        <ToggleRow
          label={t("menu.serviceCharge")}
          value={serviceCharge}
          onChange={setServiceCharge}
        />
        <ToggleRow
          label={t("menu.sendToKitchen")}
          value={sendToKitchen}
          onChange={setSendToKitchen}
        />
        <Text style={shared.label}>{t("menu.modifierGroupsFor")}</Text>
        <View style={styles.chips}>
          {catalog?.modifierGroups.map((group) => (
            <Chip
              key={group.id}
              label={group.name}
              selected={groupIds.includes(group.id)}
              onPress={() =>
                setGroupIds((ids) =>
                  ids.includes(group.id) ? ids.filter((id) => id !== group.id) : [...ids, group.id],
                )
              }
            />
          ))}
        </View>
      </SheetScrollView>
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onCancel}
          style={styles.action}
        />
        <Button
          label={t("settings.save")}
          disabled={!valid}
          onPress={save}
          style={styles.action}
          testID="product-save"
        />
      </View>
      {product ? (
        <Button
          label={t("labels.printLabel")}
          variant="ghost"
          onPress={() => {
            onCancel();
            router.push(`/labels?product=${product.id}`);
          }}
          testID="product-print-label"
        />
      ) : null}
      {product ? (
        <Button
          label={t("menu.archive")}
          variant="dangerGhost"
          onPress={async () => {
            await archive(ctx.db, scopeOf(ctx), schema.products, [product.id]);
            onDone();
          }}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md, paddingBottom: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
});
