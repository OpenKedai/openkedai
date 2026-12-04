import type { Order, ReceiptCode, ScaleRule } from "@openkedai/core";
import type { Catalog, Product } from "@openkedai/db";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  acceptCameraSighting,
  type CameraScanState,
  type CameraSighting,
  cameraScanSwitched,
  NO_CAMERA_SCAN,
} from "../pos/camera-scan";
import type { PosContext } from "../pos/context";
import { entryQuantity } from "../pos/quantity-entry";
import { findReceiptByCode, type ReceiptFound } from "../pos/receipt-lookup";
import { addScannedProduct, type Opening } from "../pos/retail-orders";
import { lookupScan, type ScanOutcome, scanCode } from "../pos/scan";
import { type ProductIndex, searchProducts } from "../pos/search";
import { haptic } from "../ui/haptics";
import { usePriceCheck } from "./use-price-check";

/** What the price sheet is asking for: an open-price product's price, or a custom amount. */
export type PriceRequest =
  | { kind: "product"; product: Product; quantity?: number }
  | { kind: "custom" };

/**
 * A scan the register couldn't use: an unknown code, text that isn't a code, a scale label whose
 * item code no item has, a weight label for an item sold by the piece (ADR 0039), a quantity it
 * can't take, or a receipt that isn't on this till (ADR 0042).
 */
export type ScanNotice =
  | { kind: "unknown" | "invalid"; code: string }
  | { kind: "scaleUnknown"; code: string; itemCode: number }
  | { kind: "scaleMismatch"; code: string; name: string }
  /** A typed quantity for an item sold by weight or a scale label: refused, cleared. */
  | { kind: "quantityRefused"; name: string }
  /** "0.5*" or "1000*" typed before a scan or a tap. */
  | { kind: "quantityInvalid"; reason: "whole" | "tooMany" }
  | { kind: "receiptMissing"; code: ReceiptCode; elsewhere: boolean };

type Options = {
  ctx: PosContext;
  staffId: string;
  catalog: Catalog;
  index: ProductIndex | null;
  order: Order | null;
  /** How a new order opens: `retail`, or the restaurant register's channel and table. */
  opening: Opening;
  /** A shop's register adds a tapped item at once; a café's opens the item sheet. */
  retail: boolean;
  /** The outlet's scale label rules (ADR 0039). */
  scaleRules?: readonly ScaleRule[];
  /** Whether this till shows stock (ADR 0040): the price check's card then has the level. */
  stockShown?: boolean;
  /** A line was added; `opened` when it opened the order. */
  onAdded: (order: Order, opened: boolean) => void;
  /** Open the item sheet (an option must be chosen, or a café's tap), with the quantity. */
  onChoose: (product: Product, quantity: number) => void;
  /** A receipt's code found its sale (ADR 0042): open its receipt. */
  onReceipt: (found: ReceiptFound) => void;
  onError: (caught: unknown) => void;
};

/**
 * The register's search, scans, quantities, price check and prices at the till (ADR 0038, the
 * till plan's Part B), shared by the retail and the restaurant register. `receiveScan` is the one
 * way a scanned code reaches the register: the camera, a code typed into the search and sent, and
 * a keyboard scanner all call it; `pick` is the one way a tapped item does.
 */
export function useRetailRegister({
  ctx,
  staffId,
  catalog,
  index,
  order,
  opening,
  retail,
  scaleRules = [],
  stockShown = false,
  onAdded,
  onChoose,
  onReceipt,
  onError,
}: Options) {
  const [query, setQuery] = useState("");
  /** The Qty pad's quantity for the next scan or tap. */
  const [pad, setPad] = useState<number | null>(null);
  const [notice, setNotice] = useState<ScanNotice | null>(null);
  const [priceFor, setPriceFor] = useState<PriceRequest | null>(null);
  /** An item sold by weight or length waiting for its weight (ADR 0039). */
  const [weighFor, setWeighFor] = useState<Product | null>(null);
  /** A parent whose variants are to be chosen from (ADR 0040). */
  const [variantFor, setVariantFor] = useState<Product | null>(null);
  const [scanning, setScanning] = useState(false);
  const check = usePriceCheck(ctx, opening, stockShown);
  const camera = useRef<CameraScanState>(NO_CAMERA_SCAN);
  // Scans arrive faster than an order is written: run them one after another, on the latest order.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const now = { order, opening, catalog, index, scaleRules, query, pad, retail, check };
  const latest = useRef(now);
  latest.current = now;
  const handlers = useRef({ onAdded, onChoose, onReceipt, onError });
  handlers.current = { onAdded, onChoose, onReceipt, onError };

  // The whole search an exact code (a SKU like "3*A" too) is never a quantity.
  const exact = useMemo(() => {
    const text = query.trim();
    return index !== null && text !== "" && lookupScan(index, text, scaleRules).kind !== "unknown";
  }, [index, query, scaleRules]);
  const entry = useMemo(
    () => (exact ? { kind: "none" as const, search: query } : entryQuantity(query, pad)),
    [exact, query, pad],
  );
  const results = useMemo(
    () => (index && entry.search.trim() !== "" ? searchProducts(index, entry.search) : []),
    [index, entry.search],
  );

  // A quantity is for this visit to the register: leaving it (checkout, settings) drops it.
  useFocusEffect(useCallback(() => () => setPad(null), []));

  /**
   * The quantity the next add takes, used up: the pad's, or a "3*" in the search (cleared, so
   * the search is empty after the add). `refused` when what was typed can't be a quantity.
   */
  const take = (): { quantity?: number; refused?: "whole" | "tooMany" } => {
    const { query: typed, pad: padded } = latest.current;
    const taken = entryQuantity(typed, padded);
    if (padded !== null) setPad(null);
    if (taken.kind !== "none" && typed !== taken.search) setQuery(taken.search);
    if (taken.kind === "refused") return { refused: taken.reason };
    return taken.kind === "quantity" ? { quantity: taken.quantity } : {};
  };

  const handle = useCallback(
    async (outcome: ScanOutcome) => {
      const { onAdded: added, onChoose: choose, onReceipt: receipt } = handlers.current;
      switch (outcome.kind) {
        case "added":
          haptic.success();
          setNotice(null);
          latest.current.order = outcome.order;
          added(outcome.order, outcome.opened);
          return;
        case "askPrice":
          setNotice(null);
          setPriceFor({ kind: "product", product: outcome.product, quantity: outcome.quantity });
          return;
        case "choose":
          setNotice(null);
          choose(outcome.product, outcome.quantity);
          return;
        case "chooseVariant":
          setNotice(null);
          setVariantFor(outcome.product);
          return;
        case "receipt": {
          const found = await findReceiptByCode(ctx, outcome.code);
          if (found.kind === "found") {
            setNotice(null);
            receipt(found.found);
            return;
          }
          haptic.error();
          setNotice({ kind: "receiptMissing", code: found.code, elsewhere: found.elsewhere });
          return;
        }
        case "askWeight":
          setNotice(null);
          setWeighFor(outcome.product);
          return;
        case "scaleMismatch":
          haptic.error();
          setNotice({ kind: outcome.kind, code: outcome.code, name: outcome.product.name });
          return;
        case "scaleUnknown":
          haptic.error();
          setNotice(outcome);
          return;
        case "quantityRefused":
          haptic.error();
          setNotice({ kind: outcome.kind, name: outcome.product.name });
          return;
        default:
          haptic.error();
          setNotice({ kind: outcome.kind, code: outcome.code });
      }
    },
    [ctx],
  );

  const enqueue = useCallback(
    (work: () => Promise<ScanOutcome | null>) => {
      queue.current = queue.current.then(async () => {
        try {
          const outcome = await work();
          if (outcome) await handle(outcome);
        } catch (caught) {
          haptic.error();
          handlers.current.onError(caught);
        }
      });
      return queue.current;
    },
    [handle],
  );

  /** A quantity that can't be used: said, and the scan or tap adds nothing. */
  const refuse = (reason: "whole" | "tooMany"): null => {
    haptic.error();
    setNotice({ kind: "quantityInvalid", reason });
    return null;
  };

  /**
   * A scanned code: adds its item (the quantity typed or set first), one more when scanned
   * again, opens a receipt's sale, or says what's wrong. In price check mode it shows the item.
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads the latest state through refs
  const receiveScan = useCallback(
    (code: string) =>
      enqueue(async () => {
        const state = latest.current;
        if (!state.index) return { kind: "unknown", code: code.trim() };
        if (state.check.on) {
          const found = lookupScan(state.index, code, state.scaleRules);
          if (found.kind === "product" && state.index.variants.has(found.product.id)) {
            return { kind: "chooseVariant", product: found.product };
          }
          if (found.kind === "product" || found.kind === "scale") {
            setNotice(null);
            await state.check.show(found.product, found.kind === "scale" ? found.label : null);
            return null;
          }
          if (found.kind === "invalid") return { ...found, code: code.trim() };
          if (found.kind === "scaleMismatch") {
            return { kind: "scaleMismatch", code: found.label.code, product: found.product };
          }
          return found;
        }
        const taken = take();
        if (taken.refused) return refuse(taken.refused);
        return scanCode(ctx, staffId, {
          index: state.index,
          order: state.order,
          code,
          opening: state.opening,
          groups: state.catalog.modifierGroups,
          rules: state.scaleRules,
          ...(taken.quantity !== undefined && { quantity: taken.quantity }),
        });
      }),
    [ctx, staffId, enqueue],
  );

  /** Adds a product as a scan of it would, with the quantity typed or set first. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads the latest state through refs
  const addProduct = useCallback(
    (product: Product) =>
      enqueue(async () => {
        const state = latest.current;
        const taken = take();
        if (taken.refused) return refuse(taken.refused);
        return addScannedProduct(
          ctx,
          staffId,
          state.order,
          product,
          state.opening,
          state.catalog.modifierGroups,
          taken.quantity,
        );
      }),
    [ctx, staffId, enqueue],
  );

  /**
   * A product tapped in the results or the grid. In price check mode (unless `selling`, as the
   * card's Add to order is): its card. Otherwise one
   * sold by weight asks its weight (a typed quantity is refused), open price asks its price, a
   * shop adds it at once, a café chooses; each with the quantity typed or set first.
   */
  const pick = (product: Product, { selling = false } = {}) => {
    const state = latest.current;
    // A parent with variants (ADR 0040) opens their choice; the variant chosen comes back here.
    if (state.index?.variants.has(product.id)) {
      setNotice(null);
      return setVariantFor(product);
    }
    if (state.check.on && !selling) {
      setNotice(null);
      void state.check.show(product, null).catch(handlers.current.onError);
      return;
    }
    if (retail && !product.unit && !product.openPrice) return void addProduct(product);
    const taken = take();
    if (taken.refused) return void refuse(taken.refused);
    if (product.unit) {
      if (taken.quantity !== undefined) return void handle({ kind: "quantityRefused", product });
      setWeighFor(product);
    } else if (product.openPrice) {
      setPriceFor({
        kind: "product",
        product,
        ...(taken.quantity && { quantity: taken.quantity }),
      });
    } else {
      handlers.current.onChoose(product, taken.quantity ?? 1);
    }
  };

  /**
   * The search's Send key: an exact code (after any "3*") adds its item and clears the search,
   * as does any text when no name matches it (so an unknown code says so); otherwise the results
   * stay.
   */
  const submitSearch = useCallback(async () => {
    const text = entry.search.trim();
    if (!text || !index) return;
    const kind = lookupScan(index, text, scaleRules).kind;
    const known = kind === "product" || kind === "scale" || kind === "receipt";
    if (!known && results.length > 0) return;
    await receiveScan(text);
    setQuery("");
  }, [entry.search, index, scaleRules, results.length, receiveScan]);

  /** A barcode the camera saw, on every frame it's in view: counts once per sighting. */
  const cameraCode = useCallback(
    (sighting: CameraSighting) => {
      // The frame's time where the scanner gives one (Android), so a late burst counts once.
      const seen = acceptCameraSighting(camera.current, sighting, Date.now());
      camera.current = seen.state;
      if (seen.accept) void receiveScan(sighting.data);
    },
    [receiveScan],
  );

  // The web build has no camera: the smoke test reaches the camera's path through this hook,
  // which shows nothing on screen.
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const target = globalThis as { openkedaiCameraScan?: (code: string) => void };
    const scanned = (code: string) => cameraCode({ data: code });
    target.openkedaiCameraScan = scanned;
    return () => {
      if (target.openkedaiCameraScan === scanned) delete target.openkedaiCameraScan;
    };
  }, [cameraCode]);

  return {
    query,
    setQuery,
    results,
    /** The quantity the next scan or tap takes, or why what was typed can't be one. */
    entry,
    pad,
    setPad,
    submitSearch,
    receiveScan,
    addProduct,
    pick,
    cameraCode,
    check,
    notice,
    clearNotice: () => setNotice(null),
    priceFor,
    askPrice: setPriceFor,
    weighFor,
    askWeight: setWeighFor,
    variantFor,
    chooseVariant: setVariantFor,
    scanning,
    setScanning: (on: boolean) => {
      camera.current = cameraScanSwitched(camera.current, on);
      setScanning(on);
    },
  };
}
