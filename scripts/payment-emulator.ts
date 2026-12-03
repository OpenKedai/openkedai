/**
 * Pretend Stripe and HitPay APIs, to try integrated payments (ADR 0027) without accounts or
 * a card reader. Run it, start the hub pointing at it, and type what the customer does:
 *
 *   node scripts/payment-emulator.ts
 *   OPENKEDAI_STRIPE_API_URL=http://127.0.0.1:12111 \
 *   OPENKEDAI_HITPAY_API_URL=http://127.0.0.1:12112 pnpm --filter @openkedai/server dev
 *
 * In the back office, Plugins: switch on "Stripe card reader" with the secret key
 * `sk_test_emulator` and the reader `tmr_emulator`, and "HitPay" with the API key
 * `hitpay-emulator-key` (and, for its card terminal, the id `tmr_hitpay_emulator`). Then take
 * a payment on the POS and type here:
 *
 *   tap       the customer taps a card on the Stripe reader
 *   decline   the customer taps a card that is declined
 *   terminal  the customer taps a card on the HitPay terminal
 *   pay       the customer pays the newest DuitNow QR
 *   fail      the newest DuitNow QR payment fails
 */
import { createServer, type IncomingMessage } from "node:http";
import { registerHooks } from "node:module";
import { createInterface } from "node:readline";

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
const { stripeEmulator, STRIPE_DECLINED_CARD } = await import(
  "../apps/server/src/payments/stripe-emulator.ts"
);
const { hitpayEmulator } = await import("../apps/server/src/payments/hitpay-emulator.ts");

const stripe = stripeEmulator();
const hitpay = hitpayEmulator();

type Handle = (
  method: string,
  url: string,
  headers: Record<string, string>,
  body?: string,
) => { status: number; json: unknown };

function serve(name: string, port: number, handle: Handle) {
  createServer(async (request: IncomingMessage, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const headers = Object.fromEntries(
      Object.entries(request.headers).map(([key, value]) => [key, String(value)]),
    );
    const answer = handle(
      request.method ?? "GET",
      request.url ?? "/",
      headers,
      Buffer.concat(chunks).toString("utf8"),
    );
    console.log(`${name}: ${request.method} ${request.url} → ${answer.status}`);
    response.writeHead(answer.status, { "content-type": "application/json" });
    response.end(JSON.stringify(answer.json));
  }).listen(port, "127.0.0.1", () => console.log(`${name} emulator on http://127.0.0.1:${port}`));
}

serve("Stripe", 12111, stripe.handle);
serve("HitPay", 12112, hitpay.handle);
console.log(
  `Stripe: secret key ${stripe.key}, reader tmr_emulator. HitPay: API key ${hitpay.key}, terminal tmr_hitpay_emulator.`,
  "\nType tap, decline, terminal, pay or fail.",
);

const newest = () =>
  hitpay
    .requests()
    .filter((request) => request.status === "pending")
    .at(-1);
createInterface({ input: process.stdin }).on("line", (line) => {
  const command = line.trim();
  if (command === "tap" || command === "decline") {
    const answer = stripe.present(
      "tmr_emulator",
      command === "tap" ? undefined : STRIPE_DECLINED_CARD,
    );
    console.log(answer.status === 200 ? `Card: ${command}` : "The reader has nothing to pay");
  } else if (command === "terminal") {
    console.log(
      hitpay.tap("tmr_hitpay_emulator") ? "Card: tap" : "The terminal has nothing to pay",
    );
  } else if (command === "pay" || command === "fail") {
    const request = newest();
    if (!request) console.log("No DuitNow QR is waiting");
    else {
      if (command === "pay") hitpay.pay(request.id);
      else hitpay.fail(request.id);
      console.log(`DuitNow QR ${request.amount}: ${command}`);
    }
  } else if (command) {
    console.log("Type tap, decline, terminal, pay or fail");
  }
});
