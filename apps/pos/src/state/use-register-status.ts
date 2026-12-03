import type { Order } from "@openkedai/core";
import { useEffect, useState } from "react";
import { sendsToKitchen, unsentKitchenLines } from "../pos/printing";
import { useReadyPos } from "./pos-provider";

/**
 * What the register watches beside the order: items waiting for the kitchen (counted only when
 * this device has a kitchen printer or the shop has a kitchen display), and whether a recent
 * print job failed (a warning that leads to the printer settings).
 */
export function useRegisterStatus(order: Order | null) {
  const { ctx, printing } = useReadyPos();
  const [kitchenCount, setKitchenCount] = useState(0);
  const [printerProblem, setPrinterProblem] = useState(false);

  useEffect(() => {
    let current = true;
    void (async () => {
      const hasKitchen = await sendsToKitchen(ctx);
      const count = order && hasKitchen ? (await unsentKitchenLines(ctx, order)).length : 0;
      if (current) setKitchenCount(count);
    })();
    return () => {
      current = false;
    };
  }, [ctx, order]);

  useEffect(() => {
    const check = () => {
      void printing.queue
        .recentJobs(10)
        .then((jobs) => setPrinterProblem(jobs.some((job) => job.status === "failed")));
    };
    check();
    return printing.queue.subscribe(check);
  }, [printing]);

  return { kitchenCount, printerProblem };
}
