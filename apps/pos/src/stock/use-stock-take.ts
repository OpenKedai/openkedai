import type { Product } from "@openkedai/db";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { acceptCameraSighting, type CameraSighting, NO_CAMERA_SCAN } from "../pos/camera-scan";
import {
  type CountScan,
  countProduct,
  countScan,
  lastPulledAt,
  removeCount,
  type StockTakeLine,
  stockTakeLines,
} from "../pos/stock-take";
import { useReadyPos } from "../state/pos-provider";
import { haptic } from "../ui/haptics";

/**
 * The stock take screen's state (ADR 0040): its lines, scans one after another (camera, keyboard
 * scanner, a code typed and sent), and what a scan asks next (a count, a variant).
 */
export function useStockTake(onProblem: (message: string | null) => void) {
  const { t, ctx, staff, catalog, productIndex, register } = useReadyPos();
  const [lines, setLines] = useState<StockTakeLine[] | null>(null);
  const [asking, setAsking] = useState<Product | null>(null);
  const [variantFor, setVariantFor] = useState<Product | null>(null);
  const [last, setLast] = useState<StockTakeLine | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const camera = useRef(NO_CAMERA_SCAN);

  const reload = useCallback(async () => {
    setLines(await stockTakeLines(ctx, catalog.products));
  }, [ctx, catalog]);
  useFocusEffect(
    useCallback(() => {
      void reload();
      void lastPulledAt(ctx).then(setLastSync);
    }, [ctx, reload]),
  );

  const outcome = useCallback(
    async (result: CountScan) => {
      switch (result.kind) {
        case "counted":
          haptic.success();
          onProblem(null);
          setLast(result.line);
          await reload();
          return;
        case "askCount":
          onProblem(null);
          setAsking(result.product);
          return;
        case "chooseVariant":
          onProblem(null);
          setVariantFor(result.product);
          return;
        case "untracked":
          haptic.error();
          onProblem(t("stock.untracked", { name: result.product.name }));
          return;
        default:
          haptic.error();
          onProblem(t("stock.unknownCode", { code: result.code }));
      }
    },
    [onProblem, reload, t],
  );

  const run = useCallback(
    (work: () => Promise<CountScan>) => {
      queue.current = queue.current.then(async () => {
        try {
          await outcome(await work());
        } catch (caught) {
          haptic.error();
          onProblem(t("common.error", { message: String(caught) }));
        }
      });
      return queue.current;
    },
    [outcome, onProblem, t],
  );

  /** A scanned or sent code: one more piece, a weight label's weight, or a question. */
  const scan = useCallback(
    (code: string) => {
      if (!productIndex || !code.trim()) return Promise.resolve();
      return run(() =>
        countScan(ctx, staff.id, { index: productIndex, code, rules: register.scaleRules }),
      );
    },
    [ctx, staff.id, productIndex, register.scaleRules, run],
  );

  /** An item tapped (search, variant): one more piece, or its count asked when measured. */
  const tapped = (product: Product) => {
    if (productIndex?.variants.has(product.id)) return setVariantFor(product);
    if (!product.trackStock) return onProblem(t("stock.untracked", { name: product.name }));
    if (product.unit) return setAsking(product);
    const already = lines?.find((line) => line.product.id === product.id)?.counted ?? 0;
    void run(async () => ({
      kind: "counted",
      line: await countProduct(ctx, staff.id, product, already + 1000),
    }));
  };

  const setCount = async (product: Product, counted: number) => {
    const line = await countProduct(ctx, staff.id, product, counted);
    setAsking(null);
    setLast(line);
    await reload();
  };

  const cameraCode = useCallback(
    (sighting: CameraSighting) => {
      // The frame's time where the scanner gives one (Android), so a late burst counts once.
      const seen = acceptCameraSighting(camera.current, sighting, Date.now());
      camera.current = seen.state;
      if (seen.accept) void scan(sighting.data);
    },
    [scan],
  );
  // The web build has no camera: the smoke reaches the camera's path through this hook.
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
    lines,
    last,
    lastSync,
    asking,
    ask: setAsking,
    variantFor,
    chooseVariant: setVariantFor,
    scan,
    tapped,
    setCount,
    cameraCode,
    remove: async (product: Product) => {
      await removeCount(ctx, product.id);
      await reload();
    },
    reload,
  };
}
