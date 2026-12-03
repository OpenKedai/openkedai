/**
 * A pretend LHDN MyInvois API, to try sending e-invoices (ADR 0029) without a MyInvois account.
 * Run it, then start the hub pointing at it:
 *
 *   node scripts/myinvois-emulator.ts [port]
 *   OPENKEDAI_MYINVOIS_API_URL=http://127.0.0.1:12113 pnpm --filter @openkedai/server dev
 *
 * In the back office, fill in E-invoicing with the TIN C12345678900, then in Plugins switch on
 * "MyInvois e-invoices" with the client ID `myinvois-emulator-id` and the secret
 * `myinvois-emulator-secret`. It checks documents the way MyInvois does that matter here (the
 * hash, the TIN, the time, the totals), and says Valid or Invalid on the second look.
 */
import { createServer, type IncomingMessage } from "node:http";
import { registerHooks } from "node:module";

// The packages import each other without file extensions; try `.ts` for a relative import.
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
const { myInvoisEmulator } = await import("../packages/myinvois/src/emulator.ts");

const emulator = myInvoisEmulator();
const port = Number(process.argv[2] ?? 12113);

createServer(async (request: IncomingMessage, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([key, value]) => [key, String(value)]),
  );
  const answer = emulator.handle(
    request.method ?? "GET",
    request.url ?? "/",
    headers,
    Buffer.concat(chunks).toString("utf8"),
  );
  console.log(`MyInvois: ${request.method} ${request.url} → ${answer.status}`);
  response.writeHead(answer.status, { "content-type": "application/json", ...answer.headers });
  response.end(JSON.stringify(answer.json));
}).listen(port, "127.0.0.1", () => {
  console.log(`MyInvois emulator on http://127.0.0.1:${port}`);
  console.log(
    `Client ID ${emulator.clientId}, secret ${emulator.clientSecret}, taxpayer TIN ${emulator.tin}.`,
  );
});
