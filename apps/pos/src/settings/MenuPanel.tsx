import { formatStock, sen } from "@openkedai/core";
import {
  archive,
  type Category,
  type ModifierGroup,
  type Product,
  saveCategory,
  schema,
} from "@openkedai/db";
import { Children, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  type CodeConflictNotice,
  clearCodeConflicts,
  codeConflictNotices,
} from "../pos/code-conflicts";
import { scopeOf } from "../pos/context";
import { useReadyPos } from "../state/pos-provider";
import { useLevels } from "../state/use-levels";
import { Button, Field, Sheet, useShared } from "../ui/components";
import { Tap } from "../ui/Tap";
import { Text, type TextInputRef } from "../ui/text";
import { font, radius, space } from "../ui/theme";
import { makeStyles } from "../ui/use-theme";
import { ModifierGroupForm } from "./ModifierGroupForm";
import { ProductForm } from "./ProductForm";

type Editing =
  | { kind: "category"; category: Category | null }
  | { kind: "product"; product: Product | null }
  | { kind: "group"; group: ModifierGroup | null }
  | null;

/** Categories, items and option groups. Changes show on the register straight away. */
export function MenuPanel() {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, money, catalog, reloadCatalog, productIndex } = useReadyPos();
  const levels = useLevels(catalog?.products ?? null);
  const [editing, setEditing] = useState<Editing>(null);
  const [conflicts, setConflicts] = useState<CodeConflictNotice[]>([]);
  useEffect(() => {
    if (catalog) void codeConflictNotices(ctx, catalog.products).then(setConflicts);
  }, [ctx, catalog]);
  if (!catalog) return null;

  const done = async () => {
    setEditing(null);
    await reloadCatalog();
  };
  // Variants (ADR 0040) listed under their parent, in till order.
  const variants = productIndex?.variants ?? new Map<string, Product[]>();
  const inGroup = new Set([...variants.values()].flat().map((product) => product.id));
  const listed = catalog.products
    .filter((product) => !inGroup.has(product.id))
    .flatMap((product) => [product, ...(variants.get(product.id) ?? [])]);
  const categoryName = new Map(catalog.categories.map((category) => [category.id, category.name]));

  return (
    <View style={styles.panel} testID="settings-menu">
      {conflicts.length > 0 ? (
        <View style={styles.conflicts} testID="code-conflicts">
          <Text style={styles.sectionTitle}>{t("menu.codeConflicts")}</Text>
          <Text style={shared.subtitle}>{t("menu.codeConflictsHint")}</Text>
          {conflicts.map((conflict) => (
            <Text key={conflict.code} style={styles.conflict}>
              {t("menu.codeConflict", {
                code: conflict.code,
                product: conflict.productName ?? t("menu.none"),
              })}
            </Text>
          ))}
          <Button
            label={t("menu.codeConflictsClear")}
            variant="secondary"
            onPress={async () => {
              await clearCodeConflicts(ctx);
              setConflicts([]);
            }}
            style={styles.conflictsDone}
          />
        </View>
      ) : null}
      <Section
        title={t("menu.categories")}
        action={t("menu.addCategory")}
        onAdd={() => setEditing({ kind: "category", category: null })}
      >
        {catalog.categories.map((category) => (
          <Item
            key={category.id}
            title={category.name}
            onPress={() => setEditing({ kind: "category", category })}
          />
        ))}
      </Section>
      <Section
        title={t("menu.products")}
        action={t("menu.addProduct")}
        onAdd={() => setEditing({ kind: "product", product: null })}
      >
        {listed.map((product) => (
          <Item
            key={product.id}
            title={
              product.parentId && variants.has(product.parentId)
                ? `↳ ${product.name}`
                : product.name
            }
            detail={[
              categoryName.get(product.categoryId ?? "") ?? t("menu.none"),
              product.taxCode,
              ...(product.sku ? [t("product.skuShort", { sku: product.sku })] : []),
              ...(variants.has(product.id)
                ? [t("menu.variantsCount", { count: variants.get(product.id)?.length ?? 0 })]
                : []),
              ...(levels && product.trackStock
                ? [
                    t("menu.onHand", {
                      quantity: formatStock(levels.get(product.id) ?? 0, product.unit),
                    }),
                  ]
                : []),
            ].join(" · ")}
            value={money(sen(product.price))}
            onPress={() => setEditing({ kind: "product", product })}
          />
        ))}
      </Section>
      <Section
        title={t("menu.modifierGroups")}
        action={t("menu.addModifierGroup")}
        onAdd={() => setEditing({ kind: "group", group: null })}
      >
        {catalog.modifierGroups.map((group) => (
          <Item
            key={group.id}
            title={group.name}
            detail={group.modifiers.map((modifier) => modifier.name).join(", ")}
            onPress={() => setEditing({ kind: "group", group })}
          />
        ))}
      </Section>

      {editing?.kind === "category" ? (
        <CategoryForm category={editing.category} onDone={done} onCancel={() => setEditing(null)} />
      ) : null}
      {editing?.kind === "product" ? (
        <ProductForm product={editing.product} onDone={done} onCancel={() => setEditing(null)} />
      ) : null}
      {editing?.kind === "group" ? (
        <ModifierGroupForm group={editing.group} onDone={done} onCancel={() => setEditing(null)} />
      ) : null}
    </View>
  );
}

function CategoryForm({
  category,
  onDone,
  onCancel,
}: {
  category: Category | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const shared = useShared();
  const { t, ctx, catalog } = useReadyPos();
  const [name, setName] = useState(category?.name ?? "");
  const sortField = useRef<TextInputRef>(null);
  const [sortOrder, setSortOrder] = useState(
    String(category?.sortOrder ?? catalog?.categories.length ?? 0),
  );
  return (
    <Sheet visible onClose={onCancel}>
      <Text style={shared.title}>{category ? category.name : t("menu.addCategory")}</Text>
      <Field
        label={t("settings.name")}
        value={name}
        onChangeText={setName}
        autoFocus
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => sortField.current?.focus()}
      />
      <Field
        ref={sortField}
        label={t("menu.sortOrder")}
        value={sortOrder}
        onChangeText={(text) => setSortOrder(text.replace(/\D/g, ""))}
        keyboardType="number-pad"
        returnKeyType="done"
      />
      <View style={styles.actions}>
        <Button
          label={t("common.cancel")}
          variant="secondary"
          onPress={onCancel}
          style={styles.action}
        />
        <Button
          label={t("settings.save")}
          disabled={!name.trim()}
          onPress={async () => {
            await saveCategory(ctx.db, scopeOf(ctx), {
              ...(category && { id: category.id }),
              name: name.trim(),
              color: category?.color ?? null,
              sortOrder: Number.parseInt(sortOrder || "0", 10),
            });
            onDone();
          }}
          style={styles.action}
        />
      </View>
      {category ? (
        <Button
          label={t("menu.archive")}
          variant="dangerGhost"
          onPress={async () => {
            await archive(ctx.db, scopeOf(ctx), schema.categories, [category.id]);
            onDone();
          }}
        />
      ) : null}
    </Sheet>
  );
}

export function Section({
  title,
  action,
  onAdd,
  empty,
  children,
}: {
  title: string;
  action: string;
  onAdd: () => void;
  /** Said in the list's place while it has nothing in it, rather than leaving a blank. */
  empty?: string;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const shared = useShared();
  const none = Children.count(children) === 0;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Button label={action} variant="secondary" onPress={onAdd} />
      </View>
      {none && empty ? (
        <Text style={shared.subtitle}>{empty}</Text>
      ) : (
        <View style={styles.list}>{children}</View>
      )}
    </View>
  );
}

export function Item({
  title,
  detail,
  value,
  onPress,
}: {
  title: string;
  detail?: string;
  value?: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const shared = useShared();
  return (
    <Tap accessibilityRole="button" onPress={onPress} style={styles.item}>
      <View style={styles.itemMain}>
        <Text style={styles.itemTitle}>{title}</Text>
        {detail ? (
          <Text style={shared.subtitle} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? <Text style={[styles.itemTitle, styles.itemValue]}>{value}</Text> : null}
    </Tap>
  );
}

const useStyles = makeStyles((c) => ({
  panel: { gap: space.xl },
  section: { gap: space.sm },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionTitle: { fontSize: font.large, fontWeight: "700", color: c.text },
  list: { backgroundColor: c.surface, borderRadius: radius.md, overflow: "hidden" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderBottomWidth: 1,
    borderBottomColor: c.surfaceMuted,
  },
  itemMain: { flex: 1, gap: 2 },
  itemTitle: { fontSize: font.body, fontWeight: "600", color: c.text },
  itemValue: { fontVariant: ["tabular-nums"] },
  actions: { flexDirection: "row", gap: space.md },
  action: { flex: 1 },
  conflicts: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: c.dangerSoft,
  },
  conflict: { fontSize: font.body, color: c.text },
  conflictsDone: { alignSelf: "flex-start" },
}));
