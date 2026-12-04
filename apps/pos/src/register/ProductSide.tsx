import type { Catalog, Product } from "@openkedai/db";
import { useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { searchToolsBeside } from "../pos/search-row";
import { WIDE_BREAKPOINT } from "../ui/theme";
import { CameraScanner } from "./CameraScanner";
import { PriceCheckCard } from "./PriceCheckCard";
import { ProductGrid } from "./ProductGrid";
import { ScanNotice } from "./ScanNotice";
import { SearchBar } from "./SearchBar";
import { SearchResults } from "./SearchResults";
import { SearchState, SearchTools } from "./SearchTools";
import { StockNotice } from "./StockNotice";
import type { useRetailRegister } from "./use-retail-register";
import type { useStockWarning } from "./use-stock-warning";

/** Whether this build can scan with the camera (not the web build). */
export const CAN_SCAN = Platform.OS !== "web";

/**
 * The register's products: the search (always on the retail register, opened on the
 * restaurant's) with its tools (Qty, Check price, Custom amount), the camera strip while
 * scanning, the next item's quantity and the price check's strip, a scan's notice, then the
 * results of a search or the categories' grid, with the price check's card over its foot.
 */
export function ProductSide({
  catalog,
  retail,
  search,
  searchOpen,
  onSearchOpen,
  onPick,
  onAddItem,
  onQty,
  stockWarning,
  bottomInset,
}: {
  catalog: Catalog;
  retail: boolean;
  search: ReturnType<typeof useRetailRegister>;
  /** The restaurant register's search bar is showing. */
  searchOpen: boolean;
  onSearchOpen: (open: boolean) => void;
  onPick: (product: Product) => void;
  /** Owners and managers add an item with a code no item has. */
  onAddItem: (code: string) => void;
  /** Open the Qty pad. */
  onQty: () => void;
  /** The out-of-stock notice after an add (ADR 0040). */
  stockWarning: ReturnType<typeof useStockWarning>;
  bottomInset: number;
}) {
  const { height, width } = useWindowDimensions();
  // The column's own width, not the window's: a tablet in portrait is wide, but the order
  // beside the products leaves too little room for the search with its tools beside it.
  const [sideWidth, setSideWidth] = useState(0);
  const beside = searchToolsBeside(width >= WIDE_BREAKPOINT, sideWidth);
  const showSearch = retail || searchOpen;
  // "3*" alone searches nothing: the grid stays for a tap.
  const searching = showSearch && search.entry.search.trim() !== "";
  return (
    <View style={styles.side} onLayout={(e) => setSideWidth(e.nativeEvent.layout.width)}>
      {showSearch ? (
        <SearchBar
          query={search.query}
          onQuery={search.setQuery}
          onSubmit={() => void search.submitSearch()}
          autoFocus={!retail}
          {...(!retail && {
            onClose: () => {
              search.setQuery("");
              onSearchOpen(false);
            },
          })}
          {...(beside && {
            trailing: <SearchTools search={search} small={false} onQty={onQty} />,
          })}
        />
      ) : null}
      {showSearch && !beside ? <SearchTools search={search} small onQty={onQty} /> : null}
      {showSearch ? <SearchState search={search} /> : null}
      {CAN_SCAN && search.scanning ? (
        // About a third of the screen: room to aim, and the results still show under it.
        <CameraScanner onCode={search.cameraCode} height={Math.round(height / 3)} />
      ) : null}
      {search.notice ? (
        <ScanNotice notice={search.notice} onAddItem={onAddItem} onClose={search.clearNotice} />
      ) : null}
      {stockWarning.notice ? (
        <StockNotice notice={stockWarning.notice} onClose={stockWarning.clear} />
      ) : null}
      {searching ? (
        <SearchResults
          query={search.entry.search}
          results={search.results}
          onPick={onPick}
          bottomInset={bottomInset}
        />
      ) : (
        <ProductGrid
          catalog={catalog}
          onPick={onPick}
          bottomInset={bottomInset}
          {...(!showSearch && { onSearch: () => onSearchOpen(true) })}
        />
      )}
      {search.check.checked ? (
        <PriceCheckCard
          checked={search.check.checked}
          quantity={search.entry.kind === "quantity" ? search.entry.quantity : null}
          onClose={search.check.dismiss}
          onAdd={() => {
            const { product } = search.check.checked ?? {};
            // Back to selling: the item goes in as a tap on it would, with any quantity.
            search.check.stop();
            if (product) search.pick(product, { selling: true });
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  side: { flex: 1 },
});
