import { CustomerDisplay, type DisplayView, type KitchenStorage } from "@openkedai/api-client";
import { useSyncExternalStore } from "react";

/** The browser's storage, or a stand-in when it is refused (a private window). */
function storage(): KitchenStorage {
  try {
    localStorage.setItem("openkedai.display.check", "1");
    localStorage.removeItem("openkedai.display.check");
    return localStorage;
  } catch {
    const items = new Map<string, string>();
    return {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
      removeItem: (key) => void items.delete(key),
    };
  }
}

const listeners = new Set<() => void>();

/** This page's customer display (ADR 0041); the hub is the page's own origin. */
export const display = new CustomerDisplay({
  baseUrl: window.location.origin,
  storage: storage(),
  onChange: () => {
    for (const listener of listeners) listener();
  },
});

/** The display's state; components using it re-render when it changes. */
export function useDisplay(): DisplayView {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => display.state,
  );
}

/** Whether the viewer asked for less motion; checked when something would move. */
export function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}
