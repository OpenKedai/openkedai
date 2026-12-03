import { useEffect } from "react";

type WakeLockSentinel = {
  release(): Promise<void>;
  addEventListener(type: "release", run: () => void): void;
};
type WakeLockNavigator = { wakeLock?: { request(type: "screen"): Promise<WakeLockSentinel> } };

/**
 * Keeps the screen on while paired, where the browser can (the Screen Wake Lock API; it needs a
 * secure context, so a hub on plain http:// leaves it to the tablet's own "stay awake" setting).
 * Browsers drop the lock when the page is hidden, so it is asked for again when it shows.
 */
export function useWakeLock(on: boolean): void {
  useEffect(() => {
    const wakeLock = (navigator as unknown as WakeLockNavigator).wakeLock;
    if (!on || !wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let stopped = false;
    const ask = () => {
      if (document.visibilityState !== "visible" || lock) return;
      wakeLock
        .request("screen")
        .then((granted) => {
          if (stopped) return void granted.release().catch(() => {});
          lock = granted;
          granted.addEventListener("release", () => {
            lock = undefined;
          });
        })
        .catch(() => {
          // Refused (battery saver, no secure context): the screen follows its own settings.
        });
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
