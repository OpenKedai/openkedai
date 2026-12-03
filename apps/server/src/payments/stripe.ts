import {
  definePlugin,
  type PaymentOutcome,
  type PaymentRequest,
  PLUGIN_API_VERSION,
  type PluginContext,
} from "@openkedai/plugin-sdk";
import { type FetchLike, formBody, ProviderError, providerFetch } from "./http";

/** Stripe's API version this plugin was written against; pinned so answers keep their shape. */
export const STRIPE_API_VERSION = "2024-06-20";

type Options = {
  /** For tests and the emulator. Default Stripe's API. */
  apiUrl?: string;
  fetch?: FetchLike;
};

type PaymentIntent = {
  id: string;
  status: string;
  amount: number;
  amount_received?: number;
  last_payment_error?: { message?: string; code?: string } | null;
  latest_charge?: {
    id: string;
    payment_method_details?: {
      card_present?: {
        brand?: string;
        last4?: string;
        receipt?: { authorization_code?: string | null } | null;
      };
    };
  } | null;
};

type Reader = {
  id: string;
  action?: {
    type: string;
    status: "in_progress" | "succeeded" | "failed";
    failure_code?: string | null;
    failure_message?: string | null;
    process_payment_intent?: { payment_intent: string };
  } | null;
};

/**
 * Stripe card readers driven by the hub (ADR 0027): Stripe's smart readers (S700, S710,
 * WisePOS E) take the card; the hub creates the PaymentIntent and hands it to the reader
 * through Stripe's API. No SDK runs in the POS app, and the key stays on the hub.
 */
export function stripePlugin(options: Options = {}) {
  const api = options.apiUrl ?? "https://api.stripe.com";
  const fetch = options.fetch ?? (globalThis.fetch as FetchLike);

  const call = async <T>(ctx: PluginContext, method: string, path: string, body?: object) => {
    const key = String(ctx.settings.secret_key ?? "");
    return providerFetch<T>(fetch, `${api}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        "stripe-version": STRIPE_API_VERSION,
        ...(body && { "content-type": "application/x-www-form-urlencoded" }),
      },
      ...(body && { body: formBody(body) }),
    });
  };
  const reader = (ctx: PluginContext) => encodeURIComponent(String(ctx.settings.reader_id ?? ""));

  /** The PaymentIntent for an attempt: created once, the attempt's id as the idempotency key. */
  const intentFor = async (request: PaymentRequest, ctx: PluginContext) => {
    if (request.ref) return request.ref;
    const created = await providerFetch<PaymentIntent>(fetch, `${api}/v1/payment_intents`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${String(ctx.settings.secret_key ?? "")}`,
        "stripe-version": STRIPE_API_VERSION,
        "content-type": "application/x-www-form-urlencoded",
        "idempotency-key": `openkedai-${request.attemptId}`,
      },
      body: formBody({
        amount: request.amount,
        currency: request.currency.toLowerCase(),
        "payment_method_types[]": "card_present",
        capture_method: "automatic",
        "metadata[openkedai_attempt]": request.attemptId,
        "metadata[openkedai_order]": request.orderId,
      }),
    });
    return created.id;
  };

  const outcomeOf = async (ctx: PluginContext, intentId: string): Promise<PaymentOutcome> => {
    const intent = await call<PaymentIntent>(
      ctx,
      "GET",
      `/v1/payment_intents/${encodeURIComponent(intentId)}?expand[]=latest_charge`,
    );
    if (intent.status === "succeeded") {
      const card = intent.latest_charge?.payment_method_details?.card_present;
      const authCode = card?.receipt?.authorization_code ?? undefined;
      return {
        state: "approved",
        amount: intent.amount_received ?? intent.amount,
        ref: intent.id,
        ...(authCode && { authCode }),
        ...(card?.brand && { cardBrand: card.brand }),
        ...(card?.last4 && { last4: card.last4 }),
        terminalId: String(ctx.settings.reader_id ?? ""),
      };
    }
    if (intent.status === "canceled") return { state: "cancelled" };
    // The reader says why it stopped: a decline, the customer cancelling, a lost connection.
    const current = await call<Reader>(ctx, "GET", `/v1/terminal/readers/${reader(ctx)}`);
    const action = current.action;
    if (action?.process_payment_intent?.payment_intent === intentId && action.status === "failed") {
      // A failed intent is cancelled, so it can never be charged later by mistake.
      await call(
        ctx,
        "POST",
        `/v1/payment_intents/${encodeURIComponent(intentId)}/cancel`,
        {},
      ).catch(() => undefined);
      const reason = action.failure_message ?? action.failure_code ?? undefined;
      return action.failure_code === "customer_canceled"
        ? { state: "cancelled", ...(reason && { reason }) }
        : { state: "declined", ...(reason && { reason }) };
    }
    return { state: "pending", ref: intent.id };
  };

  const start = async (request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome> => {
    // Also used when there is no PaymentIntent id yet (the start never reached Stripe, or its
    // answer was lost): the idempotency key gives back the same PaymentIntent.
    let intentId: string;
    try {
      intentId = await intentFor(request, ctx);
    } catch (error) {
      // Stripe refused to create it (a wrong key, a bad amount): nothing can be charged.
      if (error instanceof ProviderError && error.status < 500) {
        return { state: "declined", reason: error.message };
      }
      throw error;
    }
    try {
      await call<Reader>(
        ctx,
        "POST",
        `/v1/terminal/readers/${reader(ctx)}/process_payment_intent`,
        {
          payment_intent: intentId,
        },
      );
      return { state: "pending", ref: intentId };
    } catch (error) {
      if (!(error instanceof ProviderError) || error.status >= 500) throw error;
      // The reader refused it (busy, offline, a timeout). Stop the intent so it can't be
      // charged later, then say how it really stands: a timeout can be a false alarm.
      await call(
        ctx,
        "POST",
        `/v1/payment_intents/${encodeURIComponent(intentId)}/cancel`,
        {},
      ).catch(() => undefined);
      const outcome = await outcomeOf(ctx, intentId);
      return outcome.state === "cancelled" ? { state: "declined", reason: error.message } : outcome;
    }
  };

  const cancel = async (request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome> => {
    if (!request.ref) return { state: "cancelled" };
    await call(ctx, "POST", `/v1/terminal/readers/${reader(ctx)}/cancel_action`, {}).catch(
      () => undefined,
    );
    await call(
      ctx,
      "POST",
      `/v1/payment_intents/${encodeURIComponent(request.ref)}/cancel`,
      {},
    ).catch(() => undefined);
    // Whatever happened, say how it really ended: a card tapped just before may have paid.
    return outcomeOf(ctx, request.ref);
  };

  return definePlugin({
    id: "stripe",
    name: { en: "Stripe card reader", ms: "Pembaca kad Stripe", "zh-Hans": "Stripe 读卡器" },
    description: {
      en: "Takes card payments on a Stripe smart reader (S700, S710 or WisePOS E). Needs your Stripe account's secret key and the reader's id.",
      ms: "Menerima bayaran kad pada pembaca pintar Stripe (S700, S710 atau WisePOS E). Perlukan kunci rahsia akaun Stripe anda dan id pembaca.",
      "zh-Hans":
        "在 Stripe 智能读卡器（S700、S710 或 WisePOS E）上收取刷卡付款。需要您 Stripe 账户的密钥和读卡器 ID。",
    },
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    settings: [
      {
        key: "enabled",
        type: "boolean",
        default: false,
        label: {
          en: "Take card payments on the reader",
          ms: "Terima bayaran kad pada pembaca",
          "zh-Hans": "在读卡器上收取刷卡付款",
        },
      },
      {
        key: "secret_key",
        type: "text",
        secret: true,
        maxLength: 200,
        label: { en: "Secret key", ms: "Kunci rahsia", "zh-Hans": "密钥" },
        help: {
          en: "From the Stripe Dashboard, Developers, API keys: sk_live_… (or sk_test_… to try it). A restricted key with write access to PaymentIntents and Terminal works too.",
          ms: "Daripada Papan Pemuka Stripe, Developers, API keys: sk_live_… (atau sk_test_… untuk mencuba). Kunci terhad dengan akses tulis kepada PaymentIntents dan Terminal juga boleh.",
          "zh-Hans":
            "在 Stripe 控制台的 Developers、API keys 中获取：sk_live_…（试用时用 sk_test_…）。具有 PaymentIntents 和 Terminal 写入权限的受限密钥也可以。",
        },
      },
      {
        key: "reader_id",
        type: "text",
        maxLength: 100,
        label: { en: "Reader id", ms: "Id pembaca", "zh-Hans": "读卡器 ID" },
        help: {
          en: "tmr_…, from the Stripe Dashboard, Terminal, Readers.",
          ms: "tmr_…, daripada Papan Pemuka Stripe, Terminal, Readers.",
          "zh-Hans": "tmr_…，在 Stripe 控制台的 Terminal、Readers 中。",
        },
      },
    ],
    contributes: (settings) =>
      settings.enabled && settings.secret_key && settings.reader_id
        ? {
            tenders: [
              {
                id: "reader",
                name: { en: "Card reader", ms: "Pembaca kad", "zh-Hans": "读卡器" },
                method: "card",
                integrated: true,
              },
            ],
          }
        : {},
    setup(plugin) {
      plugin.payments({
        start,
        status: (request, ctx) => (request.ref ? outcomeOf(ctx, request.ref) : start(request, ctx)),
        cancel,
      });
    },
  });
}
