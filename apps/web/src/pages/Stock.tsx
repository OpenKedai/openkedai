import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import { money, time } from "../lib/format";
import { useHubFeature } from "../lib/hub";
import { intlTag, t } from "../lib/i18n";
import { menuQuery, type Product } from "../lib/menu";
import { useCurrency, useSession } from "../lib/session";
import type { StockFilter, StockPage } from "../lib/stock";
import { stockQuery, useMayManageStock } from "../lib/stock-api";
import { stockable } from "../lib/variants";
import { Button, Field, TextInput } from "../ui/controls";
import { Card, ErrorNotice, Loading, Notice, Page } from "../ui/layout";
import { linkButton } from "./Menu";
import { AdjustForm } from "./stock/AdjustForm";
import { CountForm } from "./stock/CountForm";
import { ExportMovements } from "./stock/ExportMovements";
import { ItemHistory } from "./stock/ItemHistory";
import { ReceiveForm } from "./stock/ReceiveForm";
import { StockTable } from "./stock/StockTable";

type Open =
  | { kind: "receive" | "adjust" | "count"; productId?: string }
  | { kind: "history"; productId: string }
  | { kind: "movements" }
  | null;

const FILTERS: readonly StockFilter[] = ["all", "low", "negative"];

/**
 * The Stock page (ADR 0040): what's on hand for every tracked item, low and below-zero filters,
 * the stock value at the latest cost; receiving, adjusting, counting, an item's history, a stock
 * take from a file, and the exports.
 */
export function Stock() {
  const session = useSession();
  const currency = useCurrency();
  const enabled = useHubFeature("stock");
  const mayManage = useMayManageStock(session.staff.role);
  const [filter, setFilter] = useState<StockFilter>("all");
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search);
  const [open, setOpen] = useState<Open>(null);
  const [done, setDone] = useState<string>();
  const query = useQuery(stockQuery(filter, deferred));
  const all = useQuery(stockQuery("all", ""));
  const menu = useQuery(menuQuery);
  const products = stockable(menu.data?.products ?? []);
  const productOf = (id: string | undefined): Product | undefined =>
    id ? products.find((product) => product.id === id) : undefined;
  const page = query.data;
  const finish = (message: string) => {
    setOpen(null);
    setDone(message);
  };
  const historyRow =
    open?.kind === "history"
      ? (all.data?.rows ?? page?.rows ?? []).find((row) => row.productId === open.productId)
      : undefined;

  const manage = (productId?: string) =>
    mayManage && (
      <>
        <Button variant="primary" onClick={() => setOpen({ kind: "receive", productId })}>
          {t("office.stock.receive")}
        </Button>
        <Button onClick={() => setOpen({ kind: "adjust", productId })}>
          {t("office.stock.adjust")}
        </Button>
        <Button onClick={() => setOpen({ kind: "count", productId })}>
          {t("office.stock.count")}
        </Button>
      </>
    );

  return (
    <Page title={t("office.stock.title")} actions={page && page.totals.products > 0 && manage()}>
      {!enabled ? null : (
        <>
          <p className="text-sm text-muted">{t("office.stock.intro")}</p>
          {!mayManage && <Notice>{t("office.stock.ownersOnly")}</Notice>}
          {done && <Notice tone="success">{done}</Notice>}
          <ErrorNotice error={query.error} />
          {!page ? (
            query.isLoading && <Loading />
          ) : page.totals.products === 0 ? (
            <Card>
              <p className="text-sm text-muted">{t("office.stock.empty")}</p>
            </Card>
          ) : (
            <>
              <Totals totals={page.totals} />
              <Card>
                <div className="mb-4 flex flex-wrap items-end gap-3">
                  <div className="flex gap-1 rounded-xl bg-chip/70 p-1" role="tablist">
                    {FILTERS.map((name) => (
                      <button
                        key={name}
                        type="button"
                        role="tab"
                        aria-selected={filter === name}
                        onClick={() => setFilter(name)}
                        className={`rounded-lg px-3 py-1.5 text-sm font-medium ${filter === name ? "bg-selected text-ink shadow-sm" : "text-muted"}`}
                      >
                        {t(`office.stock.filter.${name}`)}
                      </button>
                    ))}
                  </div>
                  <div className="min-w-48 flex-1 sm:max-w-sm">
                    <Field label={t("office.stock.search")}>
                      {(id) => (
                        <TextInput
                          id={id}
                          type="search"
                          autoComplete="off"
                          placeholder={t("office.stock.searchPlaceholder")}
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                </div>
                {page.rows.length === 0 ? (
                  <p className="text-sm text-quiet">{t("office.stock.noMatch")}</p>
                ) : (
                  <StockTable
                    rows={page.rows}
                    currency={currency}
                    onOpen={(row) => setOpen({ kind: "history", productId: row.productId })}
                  />
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-quiet">
                    {t("office.stock.asOf", { time: time(page.asOf) })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {mayManage && (
                      <Link to="/stock/take" className={linkButton}>
                        {t("office.stock.countImport")}
                      </Link>
                    )}
                    <a
                      download
                      href={`/api/admin/stock/export.csv?filter=${filter}`}
                      className={linkButton}
                    >
                      {t("office.stock.export")}
                    </a>
                    <Button onClick={() => setOpen({ kind: "movements" })}>
                      {t("office.stock.exportMovements")}
                    </Button>
                  </div>
                </div>
              </Card>
            </>
          )}
        </>
      )}
      {open?.kind === "receive" && (
        <ReceiveForm
          products={products}
          first={productOf(open.productId)}
          currency={currency}
          onClose={() => setOpen(null)}
          onDone={finish}
        />
      )}
      {open?.kind === "adjust" && (
        <AdjustForm
          products={products}
          first={productOf(open.productId)}
          onClose={() => setOpen(null)}
          onDone={finish}
        />
      )}
      {open?.kind === "count" && all.data && (
        <CountForm
          rows={all.data.rows}
          first={open.productId}
          onClose={() => setOpen(null)}
          onDone={finish}
        />
      )}
      {open?.kind === "movements" && <ExportMovements onClose={() => setOpen(null)} />}
      {historyRow && (
        <ItemHistory
          row={historyRow}
          currency={currency}
          actions={manage(historyRow.productId)}
          onClose={() => setOpen(null)}
        />
      )}
    </Page>
  );
}

/** Items tracked, low or out, below zero, and the stock value with how many have no cost. */
function Totals({ totals }: { totals: StockPage["totals"] }) {
  const currency = useCurrency();
  const format = (n: number) => n.toLocaleString(intlTag());
  const tiles = [
    { label: t("office.stock.total.products"), value: format(totals.products) },
    {
      label: t("office.stock.total.low"),
      value: format(totals.low),
      tone: totals.low > 0 ? "text-warn" : "",
    },
    {
      label: t("office.stock.total.negative"),
      value: format(totals.negative),
      tone: totals.negative > 0 ? "text-danger" : "",
    },
    {
      label: t("office.stock.totalValue"),
      value: money(totals.value, currency),
      hint:
        totals.withoutCost === 1
          ? t("office.stock.withoutCostOne")
          : totals.withoutCost > 0
            ? t("office.stock.withoutCost", { count: format(totals.withoutCost) })
            : t("office.stock.valueHint"),
    },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="stock-totals">
      {tiles.map((tile) => (
        <div key={tile.label} className="rounded-xl bg-raised p-4 shadow-sm ring-1 ring-border">
          <dt className="text-sm text-muted">{tile.label}</dt>
          <dd className={`mt-1 text-xl font-semibold tabular-nums ${tile.tone || "text-ink"}`}>
            {tile.value}
          </dd>
          {tile.hint && <dd className="mt-1 text-xs text-quiet">{tile.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
