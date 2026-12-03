import * as SystemUI from "expo-system-ui";
import { createContext, type ReactNode, useContext, useEffect, useSyncExternalStore } from "react";
import {
  Appearance,
  type ImageStyle,
  Platform,
  StyleSheet,
  type TextStyle,
  useColorScheme,
  type ViewStyle,
} from "react-native";
import { type Palette, palettes, type Scheme, type ThemeChoice } from "./theme";

/*
 * The theme while the app runs. The device's
 * choice (Light, Dark, Same as the device) is a small store here, set by the provider once it has
 * read the device's settings and by Settings; `ThemeProvider` turns it and the device's own
 * appearance into a scheme, given to the screens through context. A screen's styles are made once
 * per scheme and kept (`makeStyles`): adding items rebuilds no style object and re-renders nothing
 * for the theme, which changes only when someone changes it.
 */

let choice: ThemeChoice = "system";
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes the device's theme at once (Settings remembers it on the device; see the provider). */
export function setThemeChoice(next: ThemeChoice) {
  if (next === choice) return;
  choice = next;
  // Native parts (the keyboard, alerts, Android's navigation bar) follow the app's choice too.
  // Not on the web, which has no such override; react-native-web has no setColorScheme.
  if (Platform.OS !== "web") Appearance.setColorScheme?.(next === "system" ? "unspecified" : next);
  for (const listener of listeners) listener();
}

/** Light, Dark or Same as the device, as chosen on this device. */
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, () => choice);
}

const SchemeContext = createContext<Scheme>("light");

/** The scheme for the screens: the choice, or the device's own appearance for "system". */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const chosen = useThemeChoice();
  const device = useColorScheme();
  const scheme: Scheme = chosen === "system" ? (device === "dark" ? "dark" : "light") : chosen;
  useEffect(() => paintOutside(scheme), [scheme]);
  return <SchemeContext.Provider value={scheme}>{children}</SchemeContext.Provider>;
}

/**
 * What lies outside the screens: the root view behind them (seen while an iPad rotates or a
 * screen slides), and on the web the page itself and the browser's bar (`theme-color`).
 */
function paintOutside(scheme: Scheme) {
  const background = palettes[scheme].background;
  if (Platform.OS !== "web") {
    void SystemUI.setBackgroundColorAsync(background).catch(() => undefined);
    return;
  }
  if (typeof document === "undefined") return;
  document.documentElement.style.colorScheme = scheme;
  document.body.style.backgroundColor = background;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.remove();
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  meta.content = background;
  document.head.appendChild(meta);
}

/** The current scheme: for the status bar's icons and a text field's keyboard. */
export function useScheme(): Scheme {
  return useContext(SchemeContext);
}

/** The current theme's colours, for a colour given as a prop (a spinner, a placeholder). */
export function useColors(): Palette {
  return palettes[useContext(SchemeContext)];
}

type StyleMap = { readonly [name: string]: ViewStyle | TextStyle | ImageStyle };

/**
 * A screen's styles for the current theme: `const useStyles = makeStyles((c) => ({ … }))` at
 * module level, `const styles = useStyles()` in the component. The scheme comes second, for the
 * rare style that differs by more than a colour (a QR image's white margin in dark). Each theme's sheet is made the
 * first time it is asked for and kept, so a render costs a context read and a lookup.
 */
export function makeStyles<S extends StyleMap>(
  build: (c: Palette, scheme: Scheme) => S,
): () => Readonly<S> {
  const made: Partial<Record<Scheme, Readonly<S>>> = {};
  const sheet = (scheme: Scheme): Readonly<S> => {
    let styles = made[scheme];
    if (!styles) {
      styles = StyleSheet.create(build(palettes[scheme], scheme));
      made[scheme] = styles;
    }
    return styles;
  };
  // The hook each file names (`useStyles`): a context read and a lookup.
  return () => sheet(useContext(SchemeContext));
}
