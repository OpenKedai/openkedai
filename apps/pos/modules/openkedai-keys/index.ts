import { type EventSubscription, requireOptionalNativeModule } from "expo";

/** One key press: a character, "Enter" or "Tab", and its time in ms on the system's uptime clock. */
export type NativeKeyPress = { key: string; at: number };

/**
 * Hardware key presses for keyboard barcode scanners (M15 Part 3). It only reports keys; telling
 * a scan from typing is `src/pos/key-scanner.ts`. `null` where it isn't built in (the web
 * preview, Expo Go, an app built before this module), so there is simply no keyboard scanner.
 */
export type NativeKeys = {
  addListener(event: "onKey", listener: (press: NativeKeyPress) => void): EventSubscription;
  /** Starts reporting keys pressed while no text field has focus. */
  start(): void;
  /** Stops, and gives the keys back to the screen. */
  stop(): void;
};

export const nativeKeys = requireOptionalNativeModule<NativeKeys>("OpenKedaiKeys");
