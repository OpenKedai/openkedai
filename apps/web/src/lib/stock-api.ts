import { queryOptions, useQuery } from "@tanstack/react-query";
import { get } from "./api";
import type { StockFilter, StockPage } from "./stock";

/** The hub's stock pages (ADR 0040); every read catches the hub's stock up first. */
export const stockQuery = (filter: StockFilter, search: string) =>
  queryOptions({
    queryKey: ["stock", filter, search],
    queryFn: () =>
      get<StockPage>(`/api/admin/stock?filter=${filter}&q=${encodeURIComponent(search.trim())}`),
    placeholderData: (previous) => previous,
  });

/** Every tracked item's level, for the menu list. */
export const stockLevelsQuery = queryOptions({
  queryKey: ["stock", "all", ""],
  queryFn: () => get<StockPage>("/api/admin/stock?filter=all&q="),
});

/** The outlet as Shop settings has it, for who may manage stock. */
const outletQuery = queryOptions({
  queryKey: ["outlet"],
  queryFn: () =>
    get<{ outlet: { stockRole?: "owner" | "manager" | "cashier" } }>("/api/admin/outlet"),
});

/**
 * Whether the signed-in staff member may receive, adjust and count: the outlet's `stockRole`
 * (managers by default; the back office is only for owners and managers). True until known, as
 * the hub checks again.
 */
export function useMayManageStock(role: "owner" | "manager"): boolean {
  const stockRole = useQuery(outletQuery).data?.outlet.stockRole ?? "manager";
  return stockRole !== "owner" || role === "owner";
}
