import { isStockReason } from "@openkedai/core";
import { useInfiniteQuery } from "@tanstack/react-query";
import { get } from "../../lib/api";
import { type Currency, dateTime, money } from "../../lib/format";
import { t } from "../../lib/i18n";
import {
  cursorOf,
  differenceText,
  type Movement,
  type MovementPage,
  movementsPath,
  quantityText,
  type StockRowView,
} from "../../lib/stock";
import { Button } from "../../ui/controls";
import { Cell, Dialog, ErrorNotice, Loading, Table } from "../../ui/layout";
import { StateChip } from "./StockTable";

const SOURCES = ["office", "csv", "import", "product", "device"] as const;
const isSource = (value: string): value is (typeof SOURCES)[number] =>
  (SOURCES as readonly string[]).includes(value);

/** What a movement was, in words: an adjustment's reason, a count's source. */
function what(row: Movement): string {
  const kind = t(`office.stock.kind.${row.kind}`);
  if (row.kind === "adjusted" && row.reason) {
    // A reason a newer release added shows as written (ADR 0040).
    const reason = isStockReason(row.reason) ? t(`office.stock.reason.${row.reason}`) : row.reason;
    return `${kind} · ${reason}`;
  }
  return kind;
}

/** The details: what was counted and expected, the supplier and references, the note. */
function details(row: Movement, unit: StockRowView["unit"]): string[] {
  const parts: string[] = [];
  if (row.kind === "counted") {
    parts.push(
      t("office.stock.history.countedOf", {
        counted: quantityText(row.quantity, unit),
        expected: quantityText(row.expected ?? 0, unit),
      }),
    );
    if (row.reason && isSource(row.reason)) parts.push(t(`office.stock.source.${row.reason}`));
  }
  if (row.kind === "written_off")
    parts.push(
      t("office.stock.history.writtenOff", { quantity: quantityText(row.quantity, unit) }),
    );
  if ((row.kind === "refund" || row.kind === "written_off") && row.reason) parts.push(row.reason);
  if (row.supplier) parts.push(t("office.stock.history.supplier", { supplier: row.supplier }));
  if (row.reference) {
    const key =
      row.kind === "sale" || row.kind === "refund" || row.kind === "written_off"
        ? "office.stock.history.receipt"
        : "office.stock.history.reference";
    parts.push(t(key, { reference: row.reference }));
  }
  if (row.note) parts.push(row.note);
  return parts;
}

/**
 * One item's stock: on hand, its low level, cost and value, and its movements newest first, with
 * who, on which device, when and why; fifty at a time.
 */
export function ItemHistory({
  row,
  currency,
  actions,
  onClose,
}: {
  row: StockRowView;
  currency: Currency;
  actions?: React.ReactNode;
  onClose: () => void;
}) {
  const query = useInfiniteQuery({
    queryKey: ["stock", "movements", row.productId],
    queryFn: ({ pageParam }) => get<MovementPage>(movementsPath(row.productId, pageParam)),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => {
      const end = last.rows.at(-1);
      return last.more && end ? cursorOf(end) : undefined;
    },
  });
  const movements = query.data?.pages.flatMap((page) => page.rows) ?? [];
  const facts = [
    [t("office.stock.onHand"), quantityText(row.onHand, row.unit)],
    [t("office.stock.lowAt"), row.lowStock === null ? "—" : quantityText(row.lowStock, row.unit)],
    [t("office.stock.cost"), row.cost === null ? "—" : money(row.cost, currency)],
    [t("office.stock.value"), row.value === null ? "—" : money(row.value, currency)],
  ] as const;

  return (
    <Dialog title={t("office.stock.history.title", { name: row.name })} onClose={onClose} wide>
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {facts.map(([label, value], index) => (
            <div key={label} className="rounded-lg bg-subtle px-3 py-2 ring-1 ring-border">
              <dt className="text-xs text-quiet">{label}</dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-2 font-semibold text-ink tabular-nums">
                {value}
                {index === 0 && <StateChip row={row} />}
              </dd>
            </div>
          ))}
        </dl>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        <ErrorNotice error={query.error} />
        {query.isLoading ? (
          <Loading />
        ) : movements.length === 0 ? (
          <p className="text-sm text-quiet">{t("office.stock.history.empty")}</p>
        ) : (
          <Table
            head={[
              { label: t("office.stock.history.when"), wide: true },
              t("office.stock.history.what"),
              { label: t("office.stock.history.change"), numeric: true },
              { label: t("office.stock.history.who"), wide: true },
            ]}
          >
            {movements.map((movement) => {
              const more = details(movement, row.unit);
              const who = movement.deviceName
                ? t("office.stock.history.by", {
                    name: movement.staffName,
                    device: movement.deviceName,
                  })
                : movement.staffName;
              return (
                <tr key={movement.id}>
                  <Cell wide className="align-top text-muted whitespace-nowrap">
                    {dateTime(movement.occurredAt)}
                  </Cell>
                  <Cell className="align-top">
                    <span className="font-medium text-ink">{what(movement)}</span>
                    {more.map((text) => (
                      <span key={text} className="block text-xs break-words text-muted">
                        {text}
                      </span>
                    ))}
                    {/* Phones: when and who under what, so the details keep their width. */}
                    <span className="block text-xs text-quiet sm:hidden">
                      {dateTime(movement.occurredAt)} · {who}
                    </span>
                  </Cell>
                  <Cell
                    numeric
                    className={`align-top whitespace-nowrap ${movement.delta === 0 ? "text-quiet" : "text-ink"}`}
                  >
                    {differenceText(movement.delta, row.unit)}
                  </Cell>
                  <Cell wide className="align-top text-muted">
                    {who}
                  </Cell>
                </tr>
              );
            })}
          </Table>
        )}
        {query.hasNextPage && (
          <Button onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
            {query.isFetchingNextPage ? t("office.loading") : t("office.stock.history.more")}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
