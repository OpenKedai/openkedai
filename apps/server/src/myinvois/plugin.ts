import {
  type FetchLike,
  MYINVOIS_APIS,
  MyInvoisClient,
  type MyInvoisEnvironment,
} from "@openkedai/myinvois";
import {
  definePlugin,
  PLUGIN_API_VERSION,
  type PluginContext,
  PluginHttpError,
} from "@openkedai/plugin-sdk";
import { z } from "zod";
import { DocumentRecords, monthState } from "./records";
import {
  type Blocker,
  previousMonth,
  type RunOptions,
  runMyInvois,
  type ShopReader,
  sendMonth,
} from "./run";

export type MyInvoisPluginOptions = {
  environment: MyInvoisEnvironment;
  /** Another API, e.g. `scripts/myinvois-emulator.ts`. */
  apiUrl?: string;
  /** Reads a shop's outlet and orders: the hub's own data, which the plugin SDK doesn't cover. */
  shopOf: (tenantId: string) => ShopReader;
  fetch?: FetchLike;
  now?: () => Date;
};

const sendSchema = z.strictObject({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });

/**
 * MyInvois e-invoices (ADR 0029): each month, the hub sends the shop's consolidated e-invoice
 * for the month before, with the shop's own MyInvois client ID and secret, and follows it until
 * MyInvois has checked it. Nothing is sent until the owner enters them.
 */
export function myInvoisPlugin(options: MyInvoisPluginOptions) {
  const baseUrl = options.apiUrl ?? MYINVOIS_APIS[options.environment];
  const now = options.now ?? (() => new Date());
  // One client per shop and key, so its token lasts the hour MyInvois gives it.
  const clients = new Map<string, MyInvoisClient>();

  const clientFor = (ctx: PluginContext): MyInvoisClient | undefined => {
    const clientId = String(ctx.settings.client_id ?? "").trim();
    const clientSecret = String(ctx.settings.client_secret ?? "").trim();
    if (!clientId || !clientSecret) return undefined;
    const key = `${ctx.tenantId}\u0000${clientId}\u0000${clientSecret}`;
    let client = clients.get(key);
    if (!client) {
      client = new MyInvoisClient({
        baseUrl,
        clientId,
        clientSecret,
        ...(options.fetch && { fetch: options.fetch }),
      });
      clients.set(key, client);
    }
    return client;
  };

  const runOptions = (ctx: PluginContext): RunOptions => ({
    storage: ctx.storage,
    log: ctx.log,
    shop: options.shopOf(ctx.tenantId),
    client: clientFor(ctx),
    refunds: ctx.settings.refunds === "gross" ? "gross" : "net",
    sendDay: Number(ctx.settings.send_day ?? 3),
    now: now(),
  });

  return definePlugin({
    id: "myinvois",
    name: { en: "MyInvois e-invoices", ms: "e-Invois MyInvois", "zh-Hans": "MyInvois 电子发票" },
    description: {
      en: "Sends LHDN a consolidated e-invoice of each month's sales early the next month. Needs the business details in E-invoicing and your MyInvois client ID and secret.",
      ms: "Menghantar e-Invois disatukan bagi jualan setiap bulan kepada LHDN pada awal bulan berikutnya. Perlukan butiran perniagaan serta ID klien dan rahsia MyInvois.",
      "zh-Hans":
        "每月初向 LHDN 发送上个月销售的合并电子发票。需要电子发票页的企业资料，以及您的 MyInvois 客户端 ID 和密钥。",
    },
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    settings: [
      {
        key: "client_id",
        type: "text",
        maxLength: 100,
        label: { en: "Client ID", ms: "ID klien", "zh-Hans": "客户端 ID" },
        help: {
          en: "From the MyInvois portal: View Taxpayer Profile, Representatives, Register ERP.",
          ms: "Daripada portal MyInvois: View Taxpayer Profile, Representatives, Register ERP.",
          "zh-Hans":
            "在 MyInvois 门户的 View Taxpayer Profile、Representatives、Register ERP 中获取。",
        },
      },
      {
        key: "client_secret",
        type: "text",
        secret: true,
        maxLength: 200,
        label: { en: "Client secret", ms: "Rahsia klien", "zh-Hans": "客户端密钥" },
      },
      {
        key: "refunds",
        type: "select",
        default: "net",
        options: [
          {
            value: "net",
            label: {
              en: "Deduct from the month's sales",
              ms: "Tolak daripada jualan bulan itu",
              "zh-Hans": "从当月销售中扣除",
            },
          },
          {
            value: "gross",
            label: {
              en: "Leave for refund notes",
              ms: "Tinggalkan untuk nota bayaran balik",
              "zh-Hans": "留待退款单处理",
            },
          },
        ],
        label: {
          en: "Refunds in the same month",
          ms: "Bayaran balik dalam bulan yang sama",
          "zh-Hans": "同月退款",
        },
      },
      {
        key: "send_day",
        type: "number",
        default: 3,
        min: 1,
        max: 7,
        integer: true,
        label: {
          en: "Day of the month to send",
          ms: "Hari dalam bulan untuk menghantar",
          "zh-Hans": "每月发送日",
        },
        help: {
          en: "Last month is sent on this day or later. MyInvois wants it within 7 days of the month's end.",
          ms: "Bulan lepas dihantar pada hari ini atau selepasnya. MyInvois mahukannya dalam 7 hari selepas bulan berakhir.",
          "zh-Hans": "上个月的发票在这一天或之后发送。MyInvois 要求在月底后 7 天内提交。",
        },
      },
    ],
    setup(plugin) {
      plugin.job({
        id: "send",
        schedule: { everyMinutes: 30 },
        run: (ctx) => runMyInvois(runOptions(ctx)),
      });

      plugin.route({
        method: "GET",
        path: "/status",
        handler: (_request, ctx) => {
          const records = new DocumentRecords(ctx.storage);
          const due = previousMonth(now());
          return {
            configured: clientFor(ctx) !== undefined,
            environment: options.environment,
            sendDay: Number(ctx.settings.send_day ?? 3),
            due: {
              month: due,
              state: ctx.storage.kv.get(`empty:${due}`) ? "empty" : monthState(records.latest(due)),
            },
            months: records.recent().map(({ month, documents }) => ({
              month,
              state: monthState(documents),
              documents,
            })),
            blocker: ctx.storage.kv.get<Blocker>("blocker") ?? null,
          };
        },
      });

      plugin.route<{ month: string }>({
        method: "POST",
        path: "/send",
        body: sendSchema,
        handler: async (request, ctx) => {
          const { month } = request.body;
          if (month > previousMonth(now())) {
            throw new PluginHttpError(400, "Only a month that has ended can be sent");
          }
          const state = monthState(new DocumentRecords(ctx.storage).latest(month));
          if (state === "valid" || state === "checking") {
            throw new PluginHttpError(409, "This month is already with MyInvois");
          }
          ctx.storage.kv.delete(`empty:${month}`);
          ctx.storage.kv.delete("retryAt");
          return sendMonth(month, runOptions(ctx));
        },
      });
    },
  });
}
