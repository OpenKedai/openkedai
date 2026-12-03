import { type PrinterConnection, type PrinterTransport, toBase64 } from "@openkedai/printer";
import { Platform } from "react-native";
import { nativePrinter } from "../../modules/openkedai-printer";

/**
 * The web build's printer seam: the browser can't open a TCP socket, so the web smoke test hands
 * it a function (Playwright's `exposeFunction`) that passes the job to a virtual printer
 * (`scripts/virtual-printer.ts`). Absent everywhere else, and absent in the web build unless a
 * test sets it, so the web preview still says it can't print.
 */
type WebPrint = (host: string, port: number, base64: string) => Promise<void>;
const webPrint = (): WebPrint | null => {
  if (Platform.OS !== "web") return null;
  const hook = (globalThis as { openkedaiPrint?: WebPrint }).openkedaiPrint;
  return typeof hook === "function" ? hook : null;
};

/**
 * Sends print jobs through the app's native drivers. Network printing works
 * wherever the native module is built in; Sunmi only on Sunmi devices.
 */
export async function createNativeTransport(): Promise<PrinterTransport & { sunmi: boolean }> {
  const sunmi = nativePrinter ? await nativePrinter.sunmiAvailable().catch(() => false) : false;
  return {
    sunmi,
    supports: (kind) =>
      (nativePrinter !== null && (kind === "network" || sunmi)) ||
      (kind === "network" && webPrint() !== null),
    async send(connection: PrinterConnection, bytes: Uint8Array, timeoutMs: number) {
      const data = toBase64(bytes);
      const hook = webPrint();
      if (!nativePrinter && hook && connection.kind === "network") {
        return hook(connection.host, connection.port, data);
      }
      if (!nativePrinter) throw new Error("Printing isn't available in this build");
      if (connection.kind === "network")
        await nativePrinter.sendTcp(connection.host, connection.port, data, timeoutMs);
      else await nativePrinter.sendSunmi(data, timeoutMs);
    },
  };
}
