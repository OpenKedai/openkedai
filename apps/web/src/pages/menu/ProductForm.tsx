import type { CodeProblem, MeasureUnit } from "@openkedai/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, post } from "../../lib/api";
import { parsePrice, percent, priceInput } from "../../lib/format";
import { useHubFeature } from "../../lib/hub";
import { t, taxName } from "../../lib/i18n";
import { readScaleCode, readTare, tareInput } from "../../lib/measure";
import { type MenuData, menuQuery, type Product } from "../../lib/menu";
import { Checkbox, Field, FormButtons, Select, TextInput } from "../../ui/controls";
import { Dialog, ErrorNotice, Notice } from "../../ui/layout";
import { BarcodeField, barcodeProblem, readBarcode } from "./BarcodeField";
import { ScaleFields, SoldByField } from "./MeasureFields";
import {
  readStockDraft,
  type StockDraft,
  type StockErrors,
  StockFields,
  stockDraftOf,
} from "./StockFields";
import { VariantFields } from "./VariantFields";

type Conflict = { kind: "barcode" | "sku" | "scaleCode"; code: string };

/** Where the hub's refusal belongs: under the SKU, the barcodes, the scale code, or at the foot. */
function placeError(error: unknown): {
  sku?: string;
  barcode?: string;
  taken?: string;
  scaleCode?: string;
} {
  if (!(error instanceof ApiError)) return {};
  const conflict = error.details.conflict as Conflict | undefined;
  if (conflict?.kind === "sku") return { sku: error.message };
  if (conflict?.kind === "scaleCode") return { scaleCode: error.message };
  if (conflict?.kind === "barcode") return { barcode: error.message, taken: conflict.code };
  const { code, reason } = error.details;
  if (typeof code === "string" && typeof reason === "string")
    return { barcode: barcodeProblem(code, reason as CodeProblem), taken: code };
  return {};
}

export function ProductForm({
  data,
  product,
  onClose,
  onDelete,
  onMakeVariants,
}: {
  data: MenuData;
  product: Product | undefined;
  onClose: () => void;
  onDelete?: ((product: Product) => void) | undefined;
  /** Make variants of a saved item (ADR 0040): the dialog takes this one's place. */
  onMakeVariants?: ((product: Product) => void) | undefined;
}) {
  const stockOn = useHubFeature("stock");
  const [stock, setStock] = useState<StockDraft>(() =>
    stockDraftOf(
      product,
      data.currency,
      Boolean(product && data.products.some((each) => each.parentId === product.id)),
    ),
  );
  const [stockErrors, setStockErrors] = useState<StockErrors>({});
  const changeStock = (changes: Partial<StockDraft>) => setStock({ ...stock, ...changes });
  // A new item starts from the shop's defaults, which follow its kind of register.
  const defaults = data.productDefaults;
  const [name, setName] = useState(product?.name ?? "");
  const [price, setPrice] = useState(
    product && !(product.openPrice && product.price === 0)
      ? priceInput(product.price, data.currency)
      : "",
  );
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? data.categories[0]?.id ?? "");
  const [taxCode, setTaxCode] = useState(product?.taxCode ?? defaults.taxCode);
  const [serviceCharge, setServiceCharge] = useState(
    product?.serviceCharge ?? defaults.serviceCharge,
  );
  const [sendToKitchen, setSendToKitchen] = useState(
    product?.sendToKitchen ?? defaults.sendToKitchen,
  );
  const [groups, setGroups] = useState<string[]>(product?.modifierGroupIds ?? []);
  const [sku, setSku] = useState(product?.sku ?? "");
  const [barcodes, setBarcodes] = useState<string[]>(product?.barcodes ?? []);
  const [barcodeText, setBarcodeText] = useState("");
  const [barcodeError, setBarcodeError] = useState<string>();
  const [openPrice, setOpenPrice] = useState(product?.openPrice ?? false);
  const [unit, setUnit] = useState<MeasureUnit | null>(product?.unit ?? null);
  const [tare, setTare] = useState(tareInput(product?.tare));
  const [scaleCode, setScaleCode] = useState(product?.scaleCode ? String(product.scaleCode) : "");
  const [tareError, setTareError] = useState<string>();
  const [scaleCodeError, setScaleCodeError] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: async ({
      amount,
      codes,
      measure,
      stocked,
    }: {
      amount: number;
      codes: string[];
      measure: { unit: MeasureUnit | null; tare: number; scaleCode: number | null };
      stocked?: { body: Record<string, unknown>; count: number | null };
    }) => {
      const saved = await post<{ id: string }>("/api/admin/products", {
        ...(product && { id: product.id, sortOrder: product.sortOrder }),
        name,
        price: amount,
        categoryId: categoryId || null,
        taxCode,
        serviceCharge,
        sendToKitchen,
        modifierGroupIds: groups,
        sku: sku.trim() || null,
        barcodes: codes,
        openPrice,
        ...measure,
        ...stocked?.body,
      });
      // Tracking switched on with a count: the starting level, written after the item exists.
      if (stocked?.count !== null && stocked?.count !== undefined) {
        await post("/api/admin/stock/counts", {
          lines: [{ productId: saved.id, counted: stocked.count }],
          source: "product",
        });
      }
      return saved;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: menuQuery.queryKey });
      await queryClient.invalidateQueries({ queryKey: ["stock"] });
      onClose();
    },
  });
  const placed = placeError(save.error);
  const footError =
    save.error && !placed.sku && !placed.barcode && !placed.scaleCode ? save.error : undefined;

  return (
    <Dialog title={product ? product.name : t("office.menu.addProduct")} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          // An item priced at sale may leave its suggested price empty.
          const amount = openPrice && !price.trim() ? 0 : parsePrice(price, data.currency);
          if (amount === null || amount < 0) return setProblem(t("office.menu.error.price"));
          setProblem(undefined);
          // The tare is typed in the item's unit (0.015 kg) and sent in thousandths.
          const tareValue = unit ? readTare(tare) : 0;
          if (tareValue === null)
            return setTareError(t("office.product.tareError", { unit: unit ?? "" }));
          setTareError(undefined);
          const code = readScaleCode(scaleCode);
          if (code === undefined) return setScaleCodeError(t("office.product.scaleCodeError"));
          setScaleCodeError(undefined);
          // A code typed but not added yet still counts: people press Save straight after.
          const pending = readBarcode(barcodeText, barcodes);
          if (pending && "problem" in pending) return setBarcodeError(pending.problem);
          const codes = pending ? [...barcodes, pending.code] : barcodes;
          if (pending) {
            setBarcodes(codes);
            setBarcodeText("");
          }
          const stocked = stockOn ? readStockDraft(stock, product, unit, data.currency) : undefined;
          if (stocked && "errors" in stocked) return setStockErrors(stocked.errors);
          setStockErrors({});
          save.mutate({
            amount,
            codes,
            measure: { unit, tare: tareValue, scaleCode: code },
            ...(stocked && { stocked }),
          });
        }}
      >
        <Field label={t("office.menu.name")}>
          {(id) => (
            <TextInput
              id={id}
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <SoldByField
          unit={unit}
          onChange={(next) => {
            setUnit(next);
            // A price per unit is never typed at the sale (the hub refuses both together).
            if (next) setOpenPrice(false);
          }}
        />
        <div>
          <Checkbox
            label={t("office.menu.openPrice")}
            checked={openPrice}
            disabled={unit !== null}
            onChange={setOpenPrice}
          />
          <p className="pl-7 text-sm text-quiet">
            {unit ? t("office.product.measuredNoOpenPrice") : t("office.menu.openPriceHint")}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={`${
              unit
                ? t("office.product.pricePer", { unit })
                : t(openPrice ? "office.menu.suggestedPrice" : "office.menu.price")
            } (${data.currency.symbol})`}
            hint={openPrice ? t("office.menu.suggestedPriceHint") : undefined}
            error={problem}
          >
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                required={!openPrice}
                placeholder="12.90"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("office.menu.taxCode")}>
            {(id) => (
              <Select id={id} value={taxCode} onChange={(e) => setTaxCode(e.target.value)}>
                {data.taxCodes.map((code) => (
                  <option key={code.code} value={code.code}>
                    {code.code} · {taxName(code)}
                    {code.rateBasisPoints > 0 &&
                    !taxName(code).includes(percent(code.rateBasisPoints))
                      ? ` (${percent(code.rateBasisPoints)})`
                      : ""}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("office.menu.category")}>
            {(id) => (
              <Select id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">{t("office.menu.noCategory")}</option>
                {data.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("office.menu.sku")} hint={t("office.menu.skuHint")} error={placed.sku}>
            {(id) => (
              <TextInput
                id={id}
                maxLength={40}
                autoComplete="off"
                spellCheck={false}
                value={sku}
                onChange={(e) => {
                  setSku(e.target.value);
                  if (placed.sku) save.reset();
                }}
              />
            )}
          </Field>
        </div>
        <BarcodeField
          codes={barcodes}
          text={barcodeText}
          problem={barcodeError ?? placed.barcode}
          taken={placed.taken}
          onText={setBarcodeText}
          onChange={(codes) => {
            setBarcodes(codes);
            if (placed.barcode) save.reset();
          }}
          onProblem={setBarcodeError}
        />
        <ScaleFields
          unit={unit}
          tare={tare}
          scaleCode={scaleCode}
          tareError={tareError}
          scaleCodeError={scaleCodeError ?? placed.scaleCode}
          onTare={setTare}
          onScaleCode={(text) => {
            setScaleCode(text);
            if (placed.scaleCode) save.reset();
          }}
        />
        {stockOn && (
          <>
            <StockFields
              draft={stock}
              product={product}
              unit={unit}
              currency={data.currency}
              errors={stockErrors}
              onChange={changeStock}
            />
            <VariantFields
              data={data}
              product={product}
              draft={stock}
              errors={stockErrors}
              onChange={changeStock}
              onMakeVariants={onMakeVariants}
            />
          </>
        )}
        <div>
          <Checkbox
            label={t("office.menu.serviceCharge")}
            checked={serviceCharge}
            onChange={setServiceCharge}
          />
          <Checkbox
            label={t("office.menu.sendToKitchen")}
            checked={sendToKitchen}
            onChange={setSendToKitchen}
          />
        </div>
        {data.modifierGroups.length > 0 && (
          <fieldset>
            <legend className="mb-1 text-sm font-medium">{t("office.menu.groups")}</legend>
            {data.modifierGroups.map((group) => (
              <Checkbox
                key={group.id}
                label={group.name}
                checked={groups.includes(group.id)}
                onChange={(on) =>
                  setGroups(on ? [...groups, group.id] : groups.filter((g) => g !== group.id))
                }
              />
            ))}
          </fieldset>
        )}
        {footError ? (
          <ErrorNotice error={footError} />
        ) : (
          problem && <Notice tone="error">{problem}</Notice>
        )}
        <FormButtons
          pending={save.isPending}
          onCancel={onClose}
          onDelete={product && onDelete && (() => onDelete(product))}
        />
      </form>
    </Dialog>
  );
}
