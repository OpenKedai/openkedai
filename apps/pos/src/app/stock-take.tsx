import { Redirect } from "expo-router";
import { mayManageStockAs } from "../pos/stock";
import { usePos } from "../state/pos-provider";
import { StockTake } from "../stock/StockTake";
import { Screen } from "../ui/components";

/** A stock take on this till (ADR 0040), for the staff the outlet's `stockRole` allows. */
export default function StockTakeRoute() {
  const pos = usePos();
  if (pos.status.kind !== "ready" || !pos.staff || !pos.catalog) return <Redirect href="/" />;
  if (!pos.stock.shown || !mayManageStockAs({ stockRole: pos.register.stockRole }, pos.staff)) {
    return <Redirect href="/register" />;
  }
  return (
    <Screen>
      <StockTake />
    </Screen>
  );
}
