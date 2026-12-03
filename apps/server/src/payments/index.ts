import type { PluginDefinition } from "@openkedai/plugin-sdk";
import type { Config } from "../config";
import { hitpayPlugin } from "./hitpay";
import { stripePlugin } from "./stripe";

export { hitpayPlugin } from "./hitpay";
export { stripePlugin } from "./stripe";

/**
 * The payment plugins that come with the server (ADR 0027), off until the owner enters an
 * account's key in Plugins.
 */
export function builtInPaymentPlugins(config: Pick<Config, "paymentApis">): PluginDefinition[] {
  const { stripe, hitpay } = config.paymentApis;
  return [
    stripePlugin(stripe ? { apiUrl: stripe } : {}),
    hitpayPlugin(hitpay ? { apiUrl: hitpay } : {}),
  ];
}
