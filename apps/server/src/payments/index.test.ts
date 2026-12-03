import { describe, expect, it } from "vitest";
import { checkDefinition } from "../plugins/definition";
import { setUpPlugin } from "../plugins/registry";
import { builtInPaymentPlugins } from "./index";

describe("built-in payment plugins", () => {
  it("pass the checks every plugin must pass, and register a payment provider", async () => {
    // A built-in plugin that failed them would be left out of the server without a word.
    for (const plugin of builtInPaymentPlugins({ paymentApis: {} })) {
      expect(checkDefinition(plugin), plugin.id).toEqual({ definition: plugin });
      expect((await setUpPlugin(plugin)).payments, plugin.id).toBeDefined();
    }
  });
});
