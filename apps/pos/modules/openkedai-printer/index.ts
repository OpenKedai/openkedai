import { requireOptionalNativeModule } from "expo";

/**
 * The native printer drivers. `null` where they aren't built in (the web
 * preview, Expo Go), so callers can show "printing isn't available" instead of crashing.
 */
type NativePrinter = {
  /** Opens a TCP connection, writes the bytes (base64) and closes it. Rejects on timeout or error. */
  sendTcp(host: string, port: number, base64: string, timeoutMs: number): Promise<void>;
  /** Whether this device has a Sunmi built-in printer service. */
  sunmiAvailable(): Promise<boolean>;
  /** Sends raw ESC/POS bytes (base64) to the Sunmi built-in printer. */
  sendSunmi(base64: string, timeoutMs: number): Promise<void>;
};

export const nativePrinter = requireOptionalNativeModule<NativePrinter>("OpenKedaiPrinter");
