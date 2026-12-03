import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { EMPTY_KEYS, feedKey, type ScanOutput, tick } from "../pos/key-scanner";
import { type DeviceScanner, loadScanner } from "../pos/scanner-settings";
import { useReadyPos } from "../state/pos-provider";
import { subscribeKeys } from "./key-source";

/** How often a half-typed burst is checked for the silence that ends it. */
const TICK_MS = 50;

const clock = () => globalThis.performance?.now?.() ?? Date.now();

/**
 * Listens to a keyboard scanner while this screen is focused and `active`, with `settings`, and
 * hands over every burst: scans, typed text and cut-off scans. The ticking timer runs only while a
 * burst is open.
 */
export function useKeyScanner(
  settings: DeviceScanner | null,
  onOutput: (output: ScanOutput) => void,
  active = true,
) {
  const handler = useRef(onOutput);
  handler.current = onOutput;
  useFocusEffect(
    useCallback(() => {
      if (!settings?.enabled || !active) return;
      let state = EMPTY_KEYS;
      let timer: ReturnType<typeof setInterval> | null = null;
      // Key times come from the platform's clock (uptime on Android and iOS): this maps ours onto it.
      let offset = 0;
      const emit = (outputs: ScanOutput[]) => {
        for (const output of outputs) handler.current(output);
      };
      const stopTimer = () => {
        if (timer) clearInterval(timer);
        timer = null;
      };
      const unsubscribe = subscribeKeys((press) => {
        offset = clock() - press.at;
        const fed = feedKey(state, press, settings);
        state = fed.state;
        emit(fed.out);
        if (state.text !== "" && !timer) {
          timer = setInterval(() => {
            const ticked = tick(state, clock() - offset, settings);
            state = ticked.state;
            if (state.text === "") stopTimer();
            emit(ticked.out);
          }, TICK_MS);
        }
        return fed.consume;
      });
      return () => {
        stopTimer();
        unsubscribe();
      };
    }, [settings, active]),
  );
}

/** This device's scanner settings, read again each time the screen is focused. */
export function useDeviceScanner(): [DeviceScanner | null, (next: DeviceScanner) => void] {
  const { ctx } = useReadyPos();
  const [settings, setSettings] = useState<DeviceScanner | null>(null);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      void loadScanner(ctx).then((loaded) => {
        if (current) setSettings((old) => (same(old, loaded) ? old : loaded));
      });
      return () => {
        current = false;
      };
    }, [ctx]),
  );
  return [settings, setSettings];
}

const same = (a: DeviceScanner | null, b: DeviceScanner) =>
  a !== null && JSON.stringify(a) === JSON.stringify(b);

/**
 * The register's keyboard scanner: a scan goes where a camera scan goes (`receiveScan`), and text
 * typed on a keyboard goes into the search.
 */
export function useRegisterKeys({
  active,
  onScan,
  onTyped,
}: {
  active: boolean;
  onScan: (code: string) => unknown;
  onTyped: (text: string) => void;
}) {
  const [settings] = useDeviceScanner();
  useKeyScanner(
    settings,
    (output) => {
      if (output.kind === "scan") void onScan(output.code);
      else if (output.kind === "typed") onTyped(output.text);
    },
    active,
  );
}
