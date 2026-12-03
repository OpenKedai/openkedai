import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PosProvider, usePos } from "../state/pos-provider";
import { useStartOver } from "../state/use-start-over";
import { FONT_FILES } from "../ui/text";
import { ThemeProvider, useColors, useScheme } from "../ui/use-theme";

// The launch screen (the mark on cream, or on dark roast in dark, app.json) stays up until the fonts and the device's data
// are ready and a screen has drawn, then fades, instead of a blank moment in between. After a few seconds it goes anyway,
// so a slow start shows the app's own loading screen rather than a launch screen that never ends.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
SplashScreen.setOptions({ duration: 250, fade: true });
setTimeout(() => SplashScreen.hide(), 6000);

export default function RootLayout() {
  // The fonts are files in the app, so this takes a moment; if one fails, the system's font shows.
  const [loaded, failed] = useFonts(FONT_FILES);
  const [drawn, setDrawn] = useState(false);
  if (!loaded && !failed) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <PosProvider>
          <ThemedStatusBar />
          <HideLaunchScreen drawn={drawn} />
          <StartOver />
          <Screens onDrawn={() => setDrawn(true)} />
        </PosProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** Dark icons on cream, light ones on dark roast. */
function ThemedStatusBar() {
  return <StatusBar style={useScheme() === "dark" ? "light" : "dark"} />;
}

function Screens({ onDrawn }: { onDrawn: () => void }) {
  const c = useColors();
  return (
    <Stack
      // The page's colour behind every screen, also while one slides in (the navigator's
      // default is grey, which flashed white in dark).
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background } }}
      screenListeners={{ focus: onDrawn }}
    />
  );
}

/** Starts the screens over when the device is set up, joins a hub, signs in or locks. */
function StartOver() {
  useStartOver();
  return null;
}

/** Hides the launch screen once a screen has drawn and the device's data has loaded (or failed to). */
function HideLaunchScreen({ drawn }: { drawn: boolean }) {
  const { status } = usePos();
  const ready = drawn && status.kind !== "loading";
  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  return null;
}
