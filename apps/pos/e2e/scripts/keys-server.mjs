// Types barcodes into the Android emulator as a keyboard scanner would: key presses for each
// digit, then Enter, sent with adb. Maestro can't run a command, so the keys flow
// (e2e/flows/keyboard-scanner.yaml) asks this server over HTTP from a script
// (e2e/scripts/scan-keys.js). It listens on 127.0.0.1 only.
//
//   POST /scan?method=keyevent   body: the code. One `input keyevent` with every key and Enter,
//                                so the presses come milliseconds apart, as from a scanner.
//   POST /scan?method=text       `input text <code>`, then `input keyevent ENTER`: two commands.
//
//   E2E_KEYS_PORT=8097 node apps/pos/e2e/scripts/keys-server.mjs
import { execFile } from "node:child_process";
import { createServer } from "node:http";

const port = Number(process.env.E2E_KEYS_PORT ?? 8097);
const KEYCODE = { Enter: "66" };
for (let digit = 0; digit <= 9; digit++) KEYCODE[String(digit)] = String(7 + digit);

const adb = (args) =>
  new Promise((resolve, reject) =>
    execFile("adb", ["shell", ...args], (error, stdout, stderr) =>
      error ? reject(new Error(stderr || error.message)) : resolve(stdout),
    ),
  );

createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  let body = "";
  request.on("data", (chunk) => {
    body += chunk;
  });
  request.on("end", async () => {
    const code = body.trim();
    const method = url.searchParams.get("method") ?? "keyevent";
    const started = Date.now();
    try {
      if (request.method !== "POST" || url.pathname !== "/scan" || !/^\d{1,32}$/.test(code)) {
        throw new Error(`unexpected ${request.method} ${request.url} with "${code}"`);
      }
      if (method === "keyevent") {
        await adb(["input", "keyevent", ...[...code].map((d) => KEYCODE[d]), KEYCODE.Enter]);
      } else if (method === "text") {
        await adb(["input", "text", code, "&&", "input", "keyevent", KEYCODE.Enter]);
      } else {
        throw new Error(`unknown method ${method}`);
      }
      const ms = Date.now() - started;
      console.log(`${method} ${code}: ${ms} ms`);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, method, code, ms }));
    } catch (error) {
      console.log(`${method} ${code}: ${error.message}`);
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: false, error: error.message }));
    }
  });
}).listen(port, "127.0.0.1", () => console.log(`Keys server on 127.0.0.1:${port}`));
