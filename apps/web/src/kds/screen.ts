import { KitchenScreen, type KitchenStorage, type KitchenView } from "@openkedai/api-client";
import { useEffect, useState, useSyncExternalStore } from "react";

/** The browser's storage, or a stand-in when it is refused (a private window). */
function storage(): KitchenStorage {
  try {
    localStorage.setItem("openkedai.kds.check", "1");
    localStorage.removeItem("openkedai.kds.check");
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

/** This page's kitchen screen; the hub is the page's own origin. */
export const screen = new KitchenScreen({
  baseUrl: window.location.origin,
  storage: storage(),
  onChange: () => {
    for (const listener of listeners) listener();
  },
});

/** The screen's state; components using it re-render when it changes. */
export function useScreen(): KitchenView {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => screen.state,
  );
}

/** The time now, ticking every `ms`, for tickets' ages. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

/** A short beep for a new ticket, once the page may play sound (after a tap). */
export function beep(): void {
  try {
    const Context = window.AudioContext;
    const audio = new Context();
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0.2, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.4);
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.4);
    tone.onended = () => void audio.close();
  } catch {
    // No sound on this browser: the screen still shows the ticket.
  }
}
