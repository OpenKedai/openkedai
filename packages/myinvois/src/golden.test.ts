import { describe, expect, it } from "vitest";
import golden from "../fixtures/consolidated-invoices.json";
import { consolidatedInvoice } from "./consolidated";
import { goldenInputs } from "./golden.testkit";

describe("consolidatedInvoice, to the byte", () => {
  it("covers every kept document", () => {
    expect(Object.keys(golden.documents)).toEqual(Object.keys(goldenInputs));
  });

  for (const [name, input] of Object.entries(goldenInputs)) {
    it(`builds the same JSON as before: ${name}`, () => {
      // What is submitted is `JSON.stringify` of the document, so its keys' order counts too.
      const kept = golden.documents[name as keyof typeof golden.documents];
      expect(JSON.stringify(consolidatedInvoice(input))).toBe(JSON.stringify(kept));
    });
  }
});
