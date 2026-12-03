import type { FetchLike } from "./http";

/** Cards for the emulator, as in Stripe's test cards: anything else is approved. */
export const STRIPE_DECLINED_CARD = "4000000000000002";

type Intent = {
  id: string;
  object: "payment_intent";
  amount: number;
  amount_received: number;
  currency: string;
  status: string;
  metadata: Record<string, string>;
  last_payment_error: { code: string; message: string } | null;
  latest_charge: string | null;
};
type Charge = {
  id: string;
  object: "charge";
  amount: number;
  payment_method_details: {
    type: "card_present";
    card_present: { brand: string; last4: string; receipt: { authorization_code: string } };
  };
};
type Action = {
  type: "process_payment_intent";
  status: "in_progress" | "succeeded" | "failed";
  failure_code: string | null;
  failure_message: string | null;
  process_payment_intent: { payment_intent: string };
};
type Reader = {
  id: string;
  object: "terminal.reader";
  status: "online" | "offline";
  action: Action | null;
};

type Answer = { status: number; json: unknown };

/**
 * A stand-in for the parts of Stripe's API the Stripe plugin uses (ADR 0027): PaymentIntents
 * with idempotency keys, server-driven readers, and the test helper that presents a card on
 * a simulated reader. In memory, for tests and `scripts/payment-emulator.ts`; it follows
 * Stripe's documented answers, not every detail.
 */
export function stripeEmulator(options: { key?: string; readers?: string[] } = {}) {
  const key = options.key ?? "sk_test_emulator";
  const intents = new Map<string, Intent>();
  const charges = new Map<string, Charge>();
  const readers = new Map<string, Reader>(
    (options.readers ?? ["tmr_emulator"]).map((id) => [
      id,
      { id, object: "terminal.reader", status: "online", action: null },
    ]),
  );
  const idempotent = new Map<string, Answer>();
  const log: string[] = [];
  let failures = 0;
  let counter = 0;

  const error = (status: number, code: string, message: string): Answer => ({
    status,
    json: { error: { type: "invalid_request_error", code, message } },
  });
  const expanded = (intent: Intent) => ({
    ...intent,
    latest_charge: intent.latest_charge ? charges.get(intent.latest_charge) : null,
  });

  function present(readerId: string, number = "4242424242424242"): Answer {
    const reader = readers.get(readerId);
    const action = reader?.action;
    if (!reader || !action || action.status !== "in_progress") {
      return error(400, "terminal_reader_action_not_allowed", "The reader has nothing to pay");
    }
    const intent = intents.get(action.process_payment_intent.payment_intent) as Intent;
    if (number === STRIPE_DECLINED_CARD) {
      action.status = "failed";
      action.failure_code = "card_declined";
      action.failure_message = "Your card was declined.";
      intent.last_payment_error = { code: "card_declined", message: "Your card was declined." };
    } else {
      counter += 1;
      const charge: Charge = {
        id: `ch_${counter}`,
        object: "charge",
        amount: intent.amount,
        payment_method_details: {
          type: "card_present",
          card_present: {
            brand: "visa",
            last4: number.slice(-4),
            receipt: { authorization_code: `A${String(counter).padStart(5, "0")}` },
          },
        },
      };
      charges.set(charge.id, charge);
      intent.status = "succeeded";
      intent.amount_received = intent.amount;
      intent.latest_charge = charge.id;
      action.status = "succeeded";
    }
    return { status: 200, json: reader };
  }

  function handle(method: string, url: string, headers: Record<string, string>, body = ""): Answer {
    const { pathname } = new URL(url, "http://stripe");
    log.push(`${method} ${pathname}`);
    if (failures > 0) {
      failures -= 1;
      return error(500, "api_error", "Something went wrong on Stripe's end");
    }
    if (headers.authorization !== `Bearer ${key}`) {
      return error(401, "invalid_api_key", "Invalid API Key provided");
    }
    const form = new URLSearchParams(body);
    const route = (pattern: RegExp) => pattern.exec(pathname)?.slice(1) ?? null;

    let match = route(/^\/v1\/payment_intents$/);
    if (match && method === "POST") {
      const replay = headers["idempotency-key"] && idempotent.get(headers["idempotency-key"]);
      if (replay) return replay;
      counter += 1;
      const intent: Intent = {
        id: `pi_${counter}`,
        object: "payment_intent",
        amount: Number(form.get("amount")),
        amount_received: 0,
        currency: form.get("currency") ?? "",
        status: "requires_payment_method",
        metadata: Object.fromEntries(
          [...form.entries()]
            .filter(([name]) => name.startsWith("metadata["))
            .map(([name, value]) => [name.slice(9, -1), value]),
        ),
        last_payment_error: null,
        latest_charge: null,
      };
      intents.set(intent.id, intent);
      const answer = { status: 200, json: intent };
      if (headers["idempotency-key"]) idempotent.set(headers["idempotency-key"], answer);
      return answer;
    }
    match = route(/^\/v1\/payment_intents\/([^/]+)$/);
    if (match && method === "GET") {
      const intent = intents.get(match[0] as string);
      return intent
        ? { status: 200, json: expanded(intent) }
        : error(404, "resource_missing", "No such payment_intent");
    }
    match = route(/^\/v1\/payment_intents\/([^/]+)\/cancel$/);
    if (match && method === "POST") {
      const intent = intents.get(match[0] as string);
      if (!intent) return error(404, "resource_missing", "No such payment_intent");
      if (intent.status === "succeeded" || intent.status === "canceled") {
        return error(
          400,
          "payment_intent_unexpected_state",
          `This PaymentIntent is ${intent.status}`,
        );
      }
      intent.status = "canceled";
      return { status: 200, json: intent };
    }
    match = route(/^\/v1\/terminal\/readers\/([^/]+)$/);
    if (match && method === "GET") {
      const reader = readers.get(match[0] as string);
      return reader
        ? { status: 200, json: reader }
        : error(404, "resource_missing", "No such reader");
    }
    match = route(/^\/v1\/terminal\/readers\/([^/]+)\/process_payment_intent$/);
    if (match && method === "POST") {
      const reader = readers.get(match[0] as string);
      if (!reader) return error(404, "resource_missing", "No such reader");
      if (reader.status === "offline") {
        return error(400, "terminal_reader_offline", "Reader is currently offline");
      }
      if (reader.action?.status === "in_progress") {
        return error(
          409,
          "terminal_reader_busy",
          "Reader is currently busy processing another request",
        );
      }
      const intent = intents.get(form.get("payment_intent") ?? "");
      if (intent?.status !== "requires_payment_method") {
        return error(
          400,
          "intent_invalid_state",
          "Payment intent must be in the requires_payment_method state",
        );
      }
      reader.action = {
        type: "process_payment_intent",
        status: "in_progress",
        failure_code: null,
        failure_message: null,
        process_payment_intent: { payment_intent: intent.id },
      };
      return { status: 200, json: reader };
    }
    match = route(/^\/v1\/terminal\/readers\/([^/]+)\/cancel_action$/);
    if (match && method === "POST") {
      const reader = readers.get(match[0] as string);
      if (!reader) return error(404, "resource_missing", "No such reader");
      if (reader.action?.status !== "in_progress") {
        return error(
          400,
          "terminal_reader_action_not_allowed",
          "The reader has no action to cancel",
        );
      }
      reader.action = null;
      return { status: 200, json: reader };
    }
    match = route(/^\/v1\/test_helpers\/terminal\/readers\/([^/]+)\/present_payment_method$/);
    if (match && method === "POST") {
      return present(match[0] as string, form.get("card_present[number]") ?? undefined);
    }
    return error(404, "resource_missing", `Unrecognized request URL (${method}: ${pathname})`);
  }

  const fetch: FetchLike = async (url, init) => {
    const answer = handle(init.method, url, init.headers, init.body);
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      text: async () => JSON.stringify(answer.json),
    };
  };

  return {
    key,
    fetch,
    handle,
    /** Every request, as `METHOD /path`. */
    log,
    /** The customer taps a card on a reader; a declined card fails the payment. */
    present: (readerId: string, number?: string) => present(readerId, number),
    /** The customer presses cancel on the reader. */
    customerCancels(readerId: string) {
      const action = readers.get(readerId)?.action;
      if (action?.status !== "in_progress") return;
      action.status = "failed";
      action.failure_code = "customer_canceled";
      action.failure_message = "The customer cancelled.";
    },
    setOnline(readerId: string, online: boolean) {
      const reader = readers.get(readerId);
      if (reader) reader.status = online ? "online" : "offline";
    },
    /** The next `count` requests fail with a 500, as during an outage. */
    failNext(count = 1) {
      failures = count;
    },
    intents: () => [...intents.values()],
  };
}
