/**
 * Example plugin (ADR 0018): counts closed orders and sales per day, serves the
 * tally at `GET /api/ext/daily-tally/today`, records a "milestone" event every
 * 100th order of a day, and, when a feedback URL is set, prints a QR code for
 * it at the foot of each receipt. MIT licensed: copy it to start your own.
 */
import { definePlugin, PLUGIN_API_VERSION, PluginHttpError } from "@openkedai/plugin-sdk";

type Tally = { day: string; orders: number; sales: number };

export default definePlugin({
  id: "daily-tally",
  name: { en: "Daily tally", ms: "Kiraan harian" },
  description: "Counts closed orders per day.",
  version: "1.0.0",
  apiVersion: PLUGIN_API_VERSION,
  settings: [
    {
      key: "feedback_url",
      type: "text",
      label: "Feedback page",
      help: "Printed as a QR code on receipts. {receiptNumber} is replaced.",
      maxLength: 200,
    },
    {
      key: "milestone_every",
      type: "number",
      label: "Milestone every",
      default: 100,
      min: 1,
      integer: true,
    },
  ],
  contributes: (settings) => {
    const url = settings.feedback_url;
    return typeof url === "string" && url !== ""
      ? {
          receiptBlocks: [
            {
              id: "feedback",
              text: { en: "Tell us how we did", ms: "Beri maklum balas" },
              qr: url,
            },
          ],
        }
      : {};
  },
  setup(api) {
    api.defineEvent("milestone");

    api.onTenantStart((ctx) => {
      ctx.storage.exec(
        "CREATE TABLE IF NOT EXISTS tally (day TEXT PRIMARY KEY, orders INTEGER NOT NULL, sales INTEGER NOT NULL)",
      );
    });

    // Payments come before the close, so remember each order's paid amount.
    api.onEvent("order.payment_recorded", (event, ctx) => {
      const payment = event.payload as { paymentId: string; amount: number };
      // Delivery is at least once: remember payments so a repeat doesn't count twice.
      if (ctx.storage.kv.get(`payment:${payment.paymentId}`)) return;
      const key = `paid:${event.orderId}`;
      ctx.storage.transaction(() => {
        ctx.storage.kv.set(`payment:${payment.paymentId}`, true);
        ctx.storage.kv.set(key, (ctx.storage.kv.get<number>(key) ?? 0) + payment.amount);
      });
    });

    api.onEvent("order.closed", async (event, ctx) => {
      const day = event.occurredAt.slice(0, 10);
      const seen = `closed:${event.orderId}`;
      if (ctx.storage.kv.get(seen)) return;
      const paid = ctx.storage.kv.get<number>(`paid:${event.orderId}`) ?? 0;
      const tally = ctx.storage.transaction(() => {
        ctx.storage.run(
          "INSERT INTO tally (day, orders, sales) VALUES (?, 1, ?) ON CONFLICT(day) DO UPDATE SET orders = orders + 1, sales = sales + excluded.sales",
          [day, paid],
        );
        ctx.storage.kv.set(seen, true);
        ctx.storage.kv.delete(`paid:${event.orderId}`);
        return ctx.storage.get<Tally>("SELECT * FROM tally WHERE day = ?", [day]);
      });
      const every = Number(ctx.settings.milestone_every);
      if (tally && tally.orders % every === 0) {
        await ctx.emit("milestone", { day, orders: tally.orders });
      }
    });

    api.route({
      method: "GET",
      path: "/today",
      access: "public",
      handler: (request, ctx) => {
        const day = typeof request.query.day === "string" ? request.query.day : today();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
          throw new PluginHttpError(400, "day must be YYYY-MM-DD");
        return (
          ctx.storage.get<Tally>("SELECT * FROM tally WHERE day = ?", [day]) ?? {
            day,
            orders: 0,
            sales: 0,
          }
        );
      },
    });
  },
});

function today(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}
