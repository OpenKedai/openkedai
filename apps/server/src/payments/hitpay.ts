import { formatDecimal, parseMoney, sen } from "@openkedai/core";
import {
  definePlugin,
  type PaymentOutcome,
  type PaymentRequest,
  PLUGIN_API_VERSION,
  type PluginContext,
} from "@openkedai/plugin-sdk";
import { type FetchLike, ProviderError, providerFetch } from "./http";

export const HITPAY_API = {
  live: "https://api.hit-pay.com",
  sandbox: "https://api.sandbox.hit-pay.com",
} as const;

type Options = {
  /** For tests and the emulator: used whatever the mode setting says. */
  apiUrl?: string;
  fetch?: FetchLike;
};

type PaymentRequestBody = {
  id: string;
  status: "pending" | "completed" | "failed" | "expired" | "canceled" | "inactive" | string;
  amount: string;
  currency: string;
  reference_number?: string | null;
  qr_code_data?: { qr_code?: string; qr_code_expiry?: string | null } | null;
  /** The customer's tries at paying it. */
  payments?: { status?: string; amount?: string }[] | null;
};

/** The tender id of HitPay's Wi-Fi card terminals; `duitnow` is the QR on the POS. */
const TERMINAL = "terminal";

/** Currencies the shop sells in have two decimals (sen); HitPay takes amounts as text. */
const MINOR_UNITS = 2;

/**
 * HitPay through the hub (ADR 0027): a DuitNow QR for the exact amount, shown on the POS, and
 * card payments on a HitPay Wi-Fi terminal (FlexiPOS, WisePOS E) woken by HitPay with the
 * amount. Either way the hub creates a payment request and asks HitPay how it stands until it
 * is paid. No webhook is needed, so a hub on the shop's network works too. The API key stays
 * on the hub. Bluetooth readers (WisePad 3) only work with HitPay's own app.
 */
export function hitpayPlugin(options: Options = {}) {
  const fetch = options.fetch ?? (globalThis.fetch as FetchLike);

  const call = <T>(ctx: PluginContext, method: string, path: string, body?: object) => {
    const api =
      options.apiUrl ?? (ctx.settings.mode === "live" ? HITPAY_API.live : HITPAY_API.sandbox);
    return providerFetch<T>(fetch, `${api}${path}`, {
      method,
      headers: {
        "x-business-api-key": String(ctx.settings.api_key ?? ""),
        "x-requested-with": "XMLHttpRequest",
        accept: "application/json",
        ...(body && { "content-type": "application/json" }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
  };

  const outcomeOf = (request: PaymentRequestBody): PaymentOutcome => {
    // A payment can succeed a moment before HitPay marks its request completed: it is paid.
    const paid = request.payments?.find((payment) => payment.status === "succeeded");
    if (request.status === "completed" || paid) {
      const amount = parseMoney(paid?.amount ?? request.amount, MINOR_UNITS);
      if (amount === null)
        return { state: "unknown", reason: "HitPay sent an amount we can't read" };
      return { state: "approved", amount, ref: request.id };
    }
    switch (request.status) {
      case "failed":
        return { state: "declined", reason: "The payment failed" };
      case "expired":
        return { state: "declined", reason: "The QR code expired" };
      case "canceled":
      case "inactive":
        return { state: "cancelled" };
      default: {
        const qr = request.qr_code_data?.qr_code;
        const expiresAt = request.qr_code_data?.qr_code_expiry ?? undefined;
        return {
          state: "pending",
          ref: request.id,
          ...(qr && { display: { qr, ...(expiresAt && { expiresAt }) } }),
        };
      }
    }
  };

  const start = async (request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome> => {
    // The DuitNow QR shows on the POS; a card terminal wakes up with the amount on its screen.
    const how =
      request.tenderId === TERMINAL
        ? {
            payment_methods: ["wifi_card_reader"],
            wifi_terminal_id: String(ctx.settings.terminal_id ?? ""),
          }
        : { payment_methods: ["duitnow"], generate_qr: true };
    try {
      const created = await call<PaymentRequestBody>(ctx, "POST", "/v1/payment-requests", {
        amount: formatDecimal(sen(request.amount), MINOR_UNITS),
        currency: request.currency.toLowerCase(),
        ...how,
        reference_number: request.attemptId,
        purpose: `Order ${request.orderId.slice(-4).toUpperCase()}`,
      });
      return outcomeOf(created);
    } catch (error) {
      // HitPay refused it (a wrong key, DuitNow not on the account, a terminal not connected):
      // nothing exists to be paid.
      if (error instanceof ProviderError && error.status < 500) {
        return { state: "declined", reason: error.message };
      }
      throw error;
    }
  };

  const status = async (request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome> => {
    // No id: the start never reached HitPay, or its answer was lost. A QR nobody saw can't be
    // paid, so a new one is safe.
    if (!request.ref) return start(request, ctx);
    try {
      const current = await call<PaymentRequestBody>(
        ctx,
        "GET",
        `/v1/payment-requests/${encodeURIComponent(request.ref)}`,
      );
      // The QR the customer sees stays the same: HitPay doesn't send it again.
      return outcomeOf({ ...current, qr_code_data: null });
    } catch (error) {
      // HitPay forgets a request once it is deleted: ours only go when they are cancelled.
      if (error instanceof ProviderError && error.status === 404) return { state: "cancelled" };
      throw error;
    }
  };

  const cancel = async (request: PaymentRequest, ctx: PluginContext): Promise<PaymentOutcome> => {
    if (!request.ref) return { state: "cancelled" };
    // Paid already (perhaps a moment ago): never delete a request the customer paid.
    const before = await status(request, ctx);
    if (before.state !== "pending") return before;
    if (request.tenderId === TERMINAL) {
      // Clears the terminal's screen; a card mid-authorisation finishes, and the status says so.
      await call(ctx, "POST", "/v1/readers/cancel", {
        reader_id: String(ctx.settings.terminal_id ?? ""),
      }).catch(() => undefined);
    }
    try {
      await call(ctx, "DELETE", `/v1/payment-requests/${encodeURIComponent(request.ref)}`);
      // A payment that got through just as it was deleted still counts.
      const after = await status(request, ctx);
      return after.state === "approved" ? after : { state: "cancelled" };
    } catch (error) {
      // HitPay refuses to delete a paid request: say how it really stands.
      if (error instanceof ProviderError && error.status < 500) return status(request, ctx);
      throw error;
    }
  };

  return definePlugin({
    id: "hitpay",
    name: { en: "HitPay", ms: "HitPay", "zh-Hans": "HitPay" },
    description: {
      en: "A DuitNow QR code for the exact amount on the POS, and card payments on a HitPay Wi-Fi terminal (FlexiPOS). Records the payment once the customer pays. Needs your HitPay account's API key.",
      ms: "Kod DuitNow QR untuk jumlah tepat pada POS, dan bayaran kad pada terminal Wi-Fi HitPay (FlexiPOS). Merekod bayaran sebaik pelanggan membayar. Perlukan kunci API akaun HitPay anda.",
      "zh-Hans":
        "在 POS 上显示精确金额的 DuitNow 二维码，并在 HitPay Wi-Fi 终端（FlexiPOS）上收取刷卡付款。顾客付款后自动记录。需要您 HitPay 账户的 API 密钥。",
    },
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    settings: [
      {
        key: "enabled",
        type: "boolean",
        default: false,
        label: {
          en: "Take DuitNow QR payments",
          ms: "Terima bayaran DuitNow QR",
          "zh-Hans": "收取 DuitNow QR 付款",
        },
      },
      {
        key: "api_key",
        type: "text",
        secret: true,
        maxLength: 200,
        label: { en: "API key", ms: "Kunci API", "zh-Hans": "API 密钥" },
        help: {
          en: "From the HitPay dashboard, Settings, Payment Gateway, API Keys.",
          ms: "Daripada papan pemuka HitPay, Settings, Payment Gateway, API Keys.",
          "zh-Hans": "在 HitPay 后台的 Settings、Payment Gateway、API Keys 中获取。",
        },
      },
      {
        key: "mode",
        type: "select",
        default: "live",
        options: [
          { value: "live", label: { en: "Live", ms: "Langsung", "zh-Hans": "正式" } },
          {
            value: "sandbox",
            label: { en: "Sandbox (testing)", ms: "Sandbox (ujian)", "zh-Hans": "沙盒（测试）" },
          },
        ],
        label: { en: "Account", ms: "Akaun", "zh-Hans": "账户" },
      },
      {
        key: "terminal_id",
        type: "text",
        maxLength: 100,
        label: {
          en: "Card terminal id (optional)",
          ms: "Id terminal kad (pilihan)",
          "zh-Hans": "刷卡终端 ID（可选）",
        },
        help: {
          en: "For cards on a HitPay Wi-Fi terminal: its id from the HitPay dashboard (POS, Terminals), in In-Person Payment API mode. Bluetooth readers (WisePad 3) can't be used.",
          ms: "Untuk kad pada terminal Wi-Fi HitPay: id-nya daripada papan pemuka HitPay (POS, Terminals), dalam mod In-Person Payment API. Pembaca Bluetooth (WisePad 3) tidak boleh digunakan.",
          "zh-Hans":
            "如需在 HitPay Wi-Fi 终端上收取刷卡付款：填写 HitPay 后台 POS、Terminals 中的终端 ID。终端须处于 In-Person Payment API 模式。蓝牙读卡器（WisePad 3）不能这样使用。",
        },
      },
    ],
    contributes: (settings) => ({
      tenders: [
        ...(settings.enabled && settings.api_key
          ? [
              {
                id: "duitnow",
                name: {
                  en: "DuitNow QR (exact amount)",
                  ms: "DuitNow QR (jumlah tepat)",
                  "zh-Hans": "DuitNow QR（精确金额）",
                },
                method: "qr" as const,
                integrated: true,
              },
            ]
          : []),
        ...(settings.api_key && settings.terminal_id
          ? [
              {
                id: TERMINAL,
                name: {
                  en: "Card terminal (HitPay)",
                  ms: "Terminal kad (HitPay)",
                  "zh-Hans": "刷卡终端（HitPay）",
                },
                method: "card" as const,
                integrated: true,
              },
            ]
          : []),
      ],
    }),
    setup(plugin) {
      plugin.payments({ start, status, cancel });
    },
  });
}
