import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { del } from "../lib/api";
import { money } from "../lib/format";
import { t } from "../lib/i18n";
import { type Category, type ModifierGroup, menuQuery, type Product } from "../lib/menu";
import { Button, Field, RowButton, TextInput } from "../ui/controls";
import { Card, Cell, ErrorNotice, Loading, Page, Table } from "../ui/layout";
import { CategoryForm } from "./menu/CategoryForm";
import { MakeVariants } from "./menu/MakeVariants";
import { ModifierGroupForm } from "./menu/ModifierGroupForm";
import { ProductForm } from "./menu/ProductForm";
import { ProductTable } from "./menu/ProductTable";
import { RowActions } from "./menu/RowActions";

/** A link that looks like a secondary button (Import, Export). */
export const linkButton =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-raised px-4 text-sm font-medium text-ink ring-1 ring-control transition-colors hover:bg-hover";

type Tab = "products" | "categories" | "modifiers";
type Editing =
  | { kind: "product"; product?: Product }
  | { kind: "variants"; product: Product }
  | { kind: "category"; category?: Category }
  | { kind: "group"; group?: ModifierGroup }
  | null;

/** The menu editor: items with prices and tax codes, categories, and modifier groups. */
export function Menu() {
  const query = useQuery(menuQuery);
  const [tab, setTab] = useState<Tab>("products");
  const [editing, setEditing] = useState<Editing>(null);
  const [search, setSearch] = useState("");
  // Typing stays quick with thousands of items: the list follows a moment behind.
  const deferredSearch = useDeferredValue(search);
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: ({ path, id }: { path: string; id: string }) => del(`/api/admin/${path}/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: menuQuery.queryKey }),
  });
  const confirmArchive = (path: string, id: string, name: string) => {
    if (window.confirm(t("office.confirm.delete", { name }))) archive.mutate({ path, id });
  };

  const data = query.data;
  const addLabel = {
    products: t("office.menu.addProduct"),
    categories: t("office.menu.addCategory"),
    modifiers: t("office.menu.addGroup"),
  }[tab];
  const add = () =>
    setEditing(
      tab === "products"
        ? { kind: "product" }
        : tab === "categories"
          ? { kind: "category" }
          : { kind: "group" },
    );

  return (
    <Page
      title={t("office.menu.title")}
      actions={
        <>
          {tab === "products" && (
            <>
              <Link to="/menu/import" className={linkButton}>
                {t("office.import.button")}
              </Link>
              <a download href="/api/admin/products/export.csv" className={linkButton}>
                {t("office.export.products")}
              </a>
            </>
          )}
          <Button variant="primary" onClick={add} disabled={!data}>
            {addLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-1 rounded-xl bg-chip/70 p-1" role="tablist">
        {(["products", "categories", "modifiers"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ${tab === name ? "bg-selected shadow-sm" : "text-muted"}`}
          >
            {t(`office.menu.${name}`)}
          </button>
        ))}
      </div>
      <p className="text-sm text-quiet">{t("office.menu.synced")}</p>
      <ErrorNotice error={query.error ?? archive.error} />
      {!data ? (
        query.isLoading && <Loading />
      ) : (
        <Card>
          {tab === "products" && (
            <>
              <div className="mb-3 max-w-sm">
                <Field label={t("office.menu.search")}>
                  {(id) => (
                    <TextInput
                      id={id}
                      type="search"
                      autoComplete="off"
                      placeholder={t("office.menu.searchWeighed")}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <ProductTable
                data={data}
                search={deferredSearch}
                onEdit={(product) => setEditing({ kind: "product", product })}
                onDelete={(product) => confirmArchive("products", product.id, product.name)}
              />
            </>
          )}
          {tab === "categories" && (
            <Table
              head={[
                t("office.menu.name"),
                { label: t("office.menu.products"), numeric: true },
                { label: "", wide: true },
              ]}
            >
              {data.categories.map((category) => (
                <tr key={category.id}>
                  <Cell>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="size-3 rounded-full ring-1 ring-control"
                        style={{ background: category.color ?? "transparent" }}
                      />
                      <RowButton onClick={() => setEditing({ kind: "category", category })}>
                        {category.name}
                      </RowButton>
                    </span>
                  </Cell>
                  <Cell numeric>
                    {data.products.filter((product) => product.categoryId === category.id).length}
                  </Cell>
                  <RowActions
                    onEdit={() => setEditing({ kind: "category", category })}
                    onDelete={() => confirmArchive("categories", category.id, category.name)}
                  />
                </tr>
              ))}
            </Table>
          )}
          {tab === "modifiers" && (
            <Table
              head={[t("office.menu.name"), t("office.menu.modifier"), { label: "", wide: true }]}
            >
              {data.modifierGroups.map((group) => (
                <tr key={group.id}>
                  <Cell>
                    <RowButton onClick={() => setEditing({ kind: "group", group })}>
                      {group.name}
                    </RowButton>
                  </Cell>
                  <Cell className="text-muted">
                    {group.modifiers
                      .map((modifier) =>
                        modifier.price
                          ? `${modifier.name} (${money(modifier.price, data.currency)})`
                          : modifier.name,
                      )
                      .join(", ")}
                  </Cell>
                  <RowActions
                    onEdit={() => setEditing({ kind: "group", group })}
                    onDelete={() => confirmArchive("modifier-groups", group.id, group.name)}
                  />
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      {data && editing?.kind === "product" && (
        <ProductForm
          data={data}
          product={editing.product}
          onClose={() => setEditing(null)}
          onDelete={
            editing.product &&
            ((product) => {
              setEditing(null);
              confirmArchive("products", product.id, product.name);
            })
          }
          onMakeVariants={(product) => setEditing({ kind: "variants", product })}
        />
      )}
      {data && editing?.kind === "variants" && (
        <MakeVariants
          product={editing.product}
          currency={data.currency}
          onClose={() => setEditing({ kind: "product", product: editing.product })}
          onDone={() => setEditing({ kind: "product", product: editing.product })}
        />
      )}
      {data && editing?.kind === "group" && (
        <ModifierGroupForm
          data={data}
          group={editing.group}
          onClose={() => setEditing(null)}
          onDelete={
            editing.group &&
            ((group) => {
              setEditing(null);
              confirmArchive("modifier-groups", group.id, group.name);
            })
          }
        />
      )}
      {editing?.kind === "category" && (
        <CategoryForm
          category={editing.category}
          onClose={() => setEditing(null)}
          onDelete={
            editing.category &&
            ((category) => {
              setEditing(null);
              confirmArchive("categories", category.id, category.name);
            })
          }
        />
      )}
    </Page>
  );
}
