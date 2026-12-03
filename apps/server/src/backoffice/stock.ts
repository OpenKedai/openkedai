/**
 * Stock in the back office (ADR 0040): the stock page, receiving, adjusting and counting. Every
 * read catches the projection up first; every write is a stock event the hub writes itself
 * (`writeOfficeEvents`), so devices get it like any other. Costs stay in hub-only tables.
 */
import {
  MAX_STOCK_LINES,
  type MeasureUnit,
  type Money,
  type StockReason,
  type StockState,
  stockState,
  stockValue,
  sum,
} from "@openkedai/core";
import {
  costsOf,
  getOutlet,
  isSellable,
  loadCatalog,
  newId,
  type Product,
  setCost,
  stockLevels,
  variantGroups,
} from "@openkedai/db";
import type { ServerKey } from "@openkedai/i18n";
import type { Office } from "./context";
import { writeOfficeEvents } from "./office-events";
import { scopeOf } from "./routes-session";
import type { SignedIn } from "./session";

export type StockFilter = "all" | "low" | "negative";

/** One tracked product on the stock page. */
export type StockRowView = {
  productId: string;
  name: string;
  parentId: string | null;
  parentName: string | null;
  variantLabel: string | null;
  sku: string | null;
  unit: MeasureUnit | null;
  onHand: number;
  lowStock: number | null;
  state: StockState;
  cost: Money | null;
  value: Money | null;
};

export type StockPage = {
  rows: StockRowView[];
  /** Over every tracked product, whatever the filter. */
  totals: { products: number; low: number; negative: number; value: Money; withoutCost: number };
  asOf: string;
};

type OfficeDeps = Pick<Office, "live" | "kernel" | "now">;

/** Whether the signed-in staff member may receive, adjust and count (the outlet's `stockRole`). */
export async function mayManageStock(who: SignedIn): Promise<boolean> {
  const outlet = await getOutlet(who.tenant.db, who.tenant.outletId);
  return (outlet?.stockRole ?? "manager") !== "owner" || who.staff.role === "owner";
}

/** The products stock is kept for: tracked, active, and not a parent with variants. */
export async function stockedProducts(who: SignedIn): Promise<{
  products: Map<string, Product>;
  all: Product[];
  groups: Map<string, Product[]>;
}> {
  const { products: all } = await loadCatalog(who.tenant.db, scopeOf(who.tenant));
  const groups = variantGroups(all);
  const products = new Map(
    all.filter((p) => p.trackStock && isSellable(p, groups)).map((p) => [p.id, p]),
  );
  return { products, all, groups };
}

export async function stockPage(
  who: SignedIn,
  filter: StockFilter,
  query: string,
  now: Date,
): Promise<StockPage> {
  await who.tenant.stock.catchUp();
  const scope = scopeOf(who.tenant);
  const { products, all } = await stockedProducts(who);
  const ids = [...products.keys()];
  const [levels, costs] = await Promise.all([
    stockLevels(who.tenant.db, scope, ids),
    costsOf(who.tenant.db, scope, ids),
  ]);
  const names = new Map(all.map((p) => [p.id, p.name]));
  const rows = [...products.values()].map((product): StockRowView => {
    const onHand = levels.get(product.id) ?? 0;
    const cost = costs.get(product.id) ?? null;
    const parentName = product.parentId ? (names.get(product.parentId) ?? null) : null;
    return {
      productId: product.id,
      name: product.name,
      parentId: parentName === null ? null : product.parentId,
      parentName,
      variantLabel: product.variantLabel,
      sku: product.sku,
      unit: product.unit,
      onHand,
      lowStock: product.lowStock,
      state: stockState(onHand, product.lowStock),
      cost,
      value: cost === null ? null : stockValue(cost, onHand),
    };
  });
  // Variants sit together, under their parent's name.
  const key = (row: StockRowView) => `${row.parentName ?? row.name}\u0000${row.variantLabel ?? ""}`;
  rows.sort((a, b) => key(a).localeCompare(key(b)));
  const totals = {
    products: rows.length,
    low: rows.filter((row) => row.state !== "ok").length,
    negative: rows.filter((row) => row.onHand < 0).length,
    value: sum(rows.flatMap((row) => (row.value === null ? [] : [row.value]))),
    withoutCost: rows.filter((row) => row.cost === null).length,
  };
  const words = query.trim().toLowerCase();
  const shown = rows.filter((row) => {
    if (filter === "low" && row.state === "ok") return false;
    if (filter === "negative" && row.onHand >= 0) return false;
    if (!words) return true;
    const product = products.get(row.productId);
    const text = [row.name, row.sku, row.variantLabel, row.parentName, ...(product?.barcodes ?? [])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return text.includes(words);
  });
  return { rows: shown, totals, asOf: now.toISOString() };
}

export type StockProblem = { status: 400 | 403; key: ServerKey; params?: Record<string, string> };

/** The products named exist, are stocked and track stock; otherwise the problem to answer. */
async function checkProducts(
  who: SignedIn,
  productIds: readonly string[],
): Promise<StockProblem | undefined> {
  if (!(await mayManageStock(who))) return { status: 403, key: "server.session.ownerOnly" };
  const { all, groups } = await stockedProducts(who);
  const byId = new Map(all.map((p) => [p.id, p]));
  for (const productId of productIds) {
    const product = byId.get(productId);
    if (!product || !isSellable(product, groups)) {
      return { status: 400, key: "server.stock.unknownProduct", params: { productId } };
    }
    if (!product.trackStock) {
      return { status: 400, key: "server.stock.untracked", params: { product: product.name } };
    }
  }
  return undefined;
}

export type ReceiveInput = {
  lines: { productId: string; quantity: number; cost?: Money | null | undefined }[];
  supplier?: string | undefined;
  reference?: string | undefined;
  note?: string | undefined;
};

/** Goods received; a line's cost becomes the product's cost (source `receipt`). */
export async function receive(
  office: OfficeDeps,
  who: SignedIn,
  input: ReceiveInput,
): Promise<{ eventId: string } | StockProblem> {
  const problem = await checkProducts(
    who,
    input.lines.map((line) => line.productId),
  );
  if (problem) return problem;
  const [event] = await writeOfficeEvents(office, who.tenant, who.staff.id, (create, meta) => [
    create(
      "stock.received",
      {
        movementId: newId(),
        lines: input.lines.map(({ productId, quantity }) => ({ productId, quantity })),
        ...(input.supplier && { supplier: input.supplier }),
        ...(input.reference && { reference: input.reference }),
        ...(input.note && { note: input.note }),
      },
      meta,
    ),
  ]);
  const eventId = (event as { id: string }).id;
  const at = office.now().toISOString();
  for (const line of input.lines) {
    if (line.cost === undefined || line.cost === null) continue;
    await setCost(who.tenant.db, scopeOf(who.tenant), {
      productId: line.productId,
      cost: line.cost,
      source: "receipt",
      eventId,
      staffId: who.staff.id,
      at,
    });
  }
  return { eventId };
}

/** Stock changed for a reason; "other" needs a note. */
export async function adjust(
  office: OfficeDeps,
  who: SignedIn,
  input: { lines: { productId: string; delta: number }[]; reason: StockReason; note?: string },
): Promise<{ eventId: string } | StockProblem> {
  if (input.reason === "other" && !input.note?.trim()) {
    return { status: 400, key: "server.stock.noteRequired" };
  }
  const problem = await checkProducts(
    who,
    input.lines.map((line) => line.productId),
  );
  if (problem) return problem;
  const [event] = await writeOfficeEvents(office, who.tenant, who.staff.id, (create, meta) => [
    create(
      "stock.adjusted",
      {
        movementId: newId(),
        lines: input.lines,
        reason: input.reason,
        ...(input.note?.trim() && { note: input.note.trim() }),
      },
      meta,
    ),
  ]);
  return { eventId: (event as { id: string }).id };
}

/** Counts, checked first (role, products), then written by `writeCounts`. */
export async function setCounts(
  office: OfficeDeps,
  who: SignedIn,
  input: { lines: { productId: string; counted: number }[]; note?: string; source: string },
): Promise<{ takeId: string; lines: number } | StockProblem> {
  const problem = await checkProducts(
    who,
    input.lines.map((line) => line.productId),
  );
  if (problem) return problem;
  return writeCounts(office, who, input.lines, input.source, input.note);
}

/**
 * Writes counts as `stock.counted` events of up to 500 lines, one take. `expected` is each
 * product's level read in the hub's queue just before writing, after catching up. From an import,
 * a count equal to the level is left out (an export imported again counts nothing new).
 */
export async function writeCounts(
  office: OfficeDeps,
  who: SignedIn,
  lines: readonly { productId: string; counted: number }[],
  source: string,
  note?: string,
): Promise<{ takeId: string; lines: number }> {
  const takeId = newId();
  if (lines.length === 0) return { takeId, lines: 0 };
  const events = await writeOfficeEvents(office, who.tenant, who.staff.id, async (create, meta) => {
    await who.tenant.stock.catchUp();
    const levels = await stockLevels(
      who.tenant.db,
      scopeOf(who.tenant),
      lines.map((line) => line.productId),
    );
    const counted = lines
      .map((line) => ({ ...line, expected: levels.get(line.productId) ?? 0 }))
      .filter((line) => source !== "import" || line.counted !== line.expected);
    const written = [];
    for (let start = 0; start < counted.length; start += MAX_STOCK_LINES) {
      const part = counted.slice(start, start + MAX_STOCK_LINES);
      written.push(
        create(
          "stock.counted",
          { takeId, lines: part, source, ...(note?.trim() && { note: note.trim() }) },
          meta,
        ),
      );
    }
    return written;
  });
  const count = events.reduce(
    (total, event) => total + (event.payload as { lines: unknown[] }).lines.length,
    0,
  );
  return { takeId, lines: count };
}
