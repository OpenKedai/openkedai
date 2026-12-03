import { Platform } from "react-native";
import { nativeKeys } from "../../modules/openkedai-keys";
import type { KeyPress } from "../pos/key-scanner";

/**
 * Key presses from a keyboard (a barcode scanner, M15 Part 3), pressed while no text field has
 * focus: `keydown` on the web, the `openkedai-keys` module on Android and iOS. Only the newest
 * listener hears them (Settings' test line over the register), and the native module runs while
 * anyone listens. `onPress` returns true when the key belongs to a scan, which the web keeps from
 * the page; native code decides that on its own (see the module).
 */
export type KeyListener = (press: KeyPress) => boolean;

const listeners: KeyListener[] = [];
let detach: (() => void) | null = null;

/** Whether this build can hear a keyboard scanner at all. */
export const KEYS_AVAILABLE = Platform.OS === "web" || nativeKeys !== null;

export function subscribeKeys(listener: KeyListener): () => void {
  listeners.push(listener);
  if (!detach) detach = attach((press) => listeners.at(-1)?.(press) ?? false);
  return () => {
    const at = listeners.lastIndexOf(listener);
    if (at >= 0) listeners.splice(at, 1);
    if (listeners.length === 0 && detach) {
      detach();
      detach = null;
    }
  };
}

function attach(deliver: KeyListener): () => void {
  if (Platform.OS === "web") return attachWeb(deliver);
  const native = nativeKeys;
  if (!native) return () => {};
  try {
    const subscription = native.addListener("onKey", (press) => {
      deliver({ key: String(press.key), at: Number(press.at) });
    });
    native.start();
    return () => {
      subscription.remove();
      try {
        native.stop();
      } catch {
        // An older native build: nothing to stop.
      }
    };
  } catch {
    // A build whose module doesn't match: no keyboard scanner, and no crash.
    return () => {};
  }
}

/** Text fields keep their keys: a scan into the search goes in as text and is sent with Enter. */
function isTextField(element: Element | null): boolean {
  if (!element) return false;
  const tag = element.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    (element as HTMLElement).isContentEditable === true
  );
}

function attachWeb(deliver: KeyListener): () => void {
  const target = globalThis as unknown as Window;
  if (typeof target.addEventListener !== "function") return () => {};
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTextField(document.activeElement)) return;
    if (event.key.length !== 1 && event.key !== "Enter" && event.key !== "Tab") return;
    if (deliver({ key: event.key, at: event.timeStamp })) {
      // Before the page's own handlers: a scan's Enter must not press a focused button.
      event.preventDefault();
      event.stopPropagation();
    }
  };
  target.addEventListener("keydown", onKeyDown, true);
  return () => target.removeEventListener("keydown", onKeyDown, true);
}
