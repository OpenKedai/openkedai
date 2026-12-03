/**
 * A pretend network receipt printer for testing without hardware. It listens on
 * TCP port 9100 (like a real printer) and shows every job it receives as
 * readable text, with ESC/POS commands as [TAGS].
 *
 *   node scripts/virtual-printer.ts            # port 9100
 *   node scripts/virtual-printer.ts 9101       # another port
 *
 * In the POS app, add a network printer with this computer's IP address.
 */
import { registerHooks } from "node:module";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";

// The packages import each other without file extensions (Metro, Vite and Vitest resolve
// them); plain Node doesn't, so try `.ts` for a relative import it can't find.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".") || /\.[cm]?[jt]s$/.test(specifier)) throw error;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});
const { describe } = await import("../packages/escpos/src/describe.ts");

const port = Number(process.argv[2] ?? 9100);

const server = createServer((socket) => {
  const chunks: Buffer[] = [];
  socket.on("data", (chunk) => chunks.push(chunk));
  socket.on("end", () => {
    const bytes = new Uint8Array(Buffer.concat(chunks));
    const from = socket.remoteAddress ?? "unknown";
    console.log(
      `\n--- job from ${from}, ${bytes.length} bytes, ${new Date().toLocaleTimeString()} ---`,
    );
    console.log(describe(bytes));
  });
  socket.on("error", (error) => console.error(`connection error: ${error.message}`));
});

server.listen(port, () => {
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry?.address);
  console.log(`Virtual printer listening on port ${port}`);
  console.log(
    `Add it in the POS app as: ${addresses.join(" or ") || "this computer's IP"}, port ${port}`,
  );
});
