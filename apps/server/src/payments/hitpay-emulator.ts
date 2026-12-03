import type { FetchLike } from "./http";

type Request = {
  id: string;
  amount: string;
  currency: string;
  status: "pending" | "completed" | "failed" | "expired" | "canceled";
  reference_number: string | null;
  payment_methods: string[];
  qr_code_data: { qr_code: string; qr_code_expiry: string };
  payments: { status: "succeeded" | "failed"; amount: string }[];
};

type Answer = { status: number; json: unknown };

/**
 * A stand-in for the parts of HitPay's API the HitPay plugin uses (ADR 0027): payment
 * requests with a QR code, their status, and deleting one. In memory, for tests and
 * `scripts/payment-emulator.ts`. HitPay's sandbox has no DuitNow, so this is how the plugin
 * is checked until one small real payment.
 */
export function hitpayEmulator(options: { key?: string; terminals?: string[] } = {}) {
  const key = options.key ?? "hitpay-emulator-key";
  const terminals = new Set(options.terminals ?? ["tmr_hitpay_emulator"]);
  const requests = new Map<string, Request>();
  /** What each terminal shows: the payment request waiting on it. */
  const onTerminal = new Map<string, string>();
  const cancelledOnTerminal: string[] = [];
  const deleted: Request[] = [];
  let counter = 0;
  let failures = 0;

  function handle(method: string, url: string, headers: Record<string, string>, body = ""): Answer {
    const { pathname } = new URL(url, "http://hitpay");
    if (failures > 0) {
      failures -= 1;
      return { status: 503, json: { message: "Service unavailable" } };
    }
    if (headers["x-business-api-key"] !== key) {
      return { status: 401, json: { message: "Unauthenticated." } };
    }
    if (pathname === "/v1/payment-requests" && method === "POST") {
      const input = JSON.parse(body || "{}") as Record<string, unknown>;
      if (typeof input.amount !== "string" || !/^\d+\.\d{2}$/.test(input.amount)) {
        return { status: 422, json: { message: "The amount format is invalid." } };
      }
      const methods = (input.payment_methods as string[] | undefined) ?? [];
      const terminal = methods.includes("wifi_card_reader") ? String(input.wifi_terminal_id) : null;
      if (terminal !== null && !terminals.has(terminal)) {
        return {
          status: 400,
          json: {
            message:
              "This terminal is not connected to your business. Please go to Settings > Check Reader Connection > Select a terminal, or contact support@hit-pay.com if you face any issues.",
          },
        };
      }
      counter += 1;
      const id = `9ef68e2e-0000-4000-8000-${String(counter).padStart(12, "0")}`;
      if (terminal !== null) onTerminal.set(terminal, id);
      const request: Request = {
        id,
        amount: input.amount,
        currency: String(input.currency ?? ""),
        status: "pending",
        reference_number:
          typeof input.reference_number === "string" ? input.reference_number : null,
        payment_methods: (input.payment_methods as string[]) ?? [],
        payments: [],
        qr_code_data: {
          qr_code: `00020101021226580014A000000615000101065887330208DUITNOW${id}5303458540${input.amount}`,
          qr_code_expiry: new Date(Date.now() + 15 * 60_000).toISOString(),
        },
      };
      requests.set(id, request);
      if (terminal !== null) {
        // A terminal payment has no QR: the amount shows on the terminal itself.
        const { qr_code_data: _, ...withoutQr } = request;
        return { status: 201, json: withoutQr };
      }
      return { status: 201, json: request };
    }
    if (pathname === "/v1/readers/cancel" && method === "POST") {
      const reader = String((JSON.parse(body || "{}") as { reader_id?: unknown }).reader_id);
      if (!terminals.has(reader)) return { status: 400, json: { message: "Reader not found." } };
      onTerminal.delete(reader);
      cancelledOnTerminal.push(reader);
      return { status: 204, json: 1 };
    }
    const match = /^\/v1\/payment-requests\/([^/]+)$/.exec(pathname);
    const request = match && requests.get(match[1] as string);
    if (match && !request) return { status: 404, json: { message: "Not found." } };
    if (request && method === "GET") {
      const { qr_code_data: _, ...rest } = request;
      return { status: 200, json: rest };
    }
    if (request && method === "DELETE") {
      if (request.status === "completed") {
        return { status: 400, json: { message: "Completed payment request can't be deleted." } };
      }
      // HitPay forgets a deleted request: asking about it again answers 404.
      requests.delete(request.id);
      deleted.push(request);
      return { status: 200, json: { success: true } };
    }
    return { status: 404, json: { message: "Not found." } };
  }

  const fetch: FetchLike = async (url, init) => {
    const answer = handle(init.method, url, init.headers, init.body);
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      text: async () => JSON.stringify(answer.json),
    };
  };

  const set = (id: string, status: Request["status"]) => {
    const request = requests.get(id);
    if (!request) return;
    request.status = status;
    if (status === "completed")
      request.payments.push({ status: "succeeded", amount: request.amount });
    if (status === "failed") request.payments.push({ status: "failed", amount: request.amount });
  };

  return {
    key,
    fetch,
    handle,
    /** The customer scans the QR and pays. */
    pay: (id: string) => set(id, "completed"),
    /**
     * The customer paid, but HitPay hasn't marked the request completed yet (about a second in
     * the sandbox). Deleting it is still allowed, as the worst case.
     */
    paidNotCompleted(id: string) {
      const request = requests.get(id);
      request?.payments.push({ status: "succeeded", amount: request.amount });
    },
    /** The customer taps a card on the terminal: it pays what the terminal shows. */
    tap(terminal: string) {
      const id = onTerminal.get(terminal);
      if (id) set(id, "completed");
      onTerminal.delete(terminal);
      return id !== undefined;
    },
    /** Readers the hub asked to clear. */
    cancelledOnTerminal,
    fail: (id: string) => set(id, "failed"),
    expire: (id: string) => set(id, "expired"),
    failNext(count = 1) {
      failures = count;
    },
    /** Every request made, deleted ones included, in order. */
    requests: () => [...requests.values(), ...deleted].sort((a, b) => a.id.localeCompare(b.id)),
    /** The ids of deleted requests. */
    deleted: () => deleted.map((request) => request.id),
  };
}
