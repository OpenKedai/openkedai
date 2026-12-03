import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { phaseOf, startOverAt } from "../pos/phase";
import { usePos } from "./pos-provider";

/**
 * Starts the screen history over when the device's state changes (set up, joined a hub, signed
 * in, locked), so swiping back never reaches setup after the shop exists, or the register after
 * locking. Screens don't navigate for these changes themselves.
 */
export function useStartOver() {
  const { status, staff } = usePos();
  const router = useRouter();
  const phase = phaseOf(status, staff !== null);
  const last = useRef(phase);
  useEffect(() => {
    const href = startOverAt(last.current, phase);
    last.current = phase;
    if (!href) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace(href);
  }, [phase, router]);
}
