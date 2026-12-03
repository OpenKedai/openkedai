import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

type Property =
  | { type: "property"; key: string; value: string }
  | { type: "comment"; value: string };

const require = createRequire(import.meta.url);
const { disableDocumentScanner } = require("./camera-scanners.js") as {
  disableDocumentScanner: (properties: Property[]) => Property[];
};

const KEY = "expo.camera.document-scanner-enabled";

describe("disableDocumentScanner", () => {
  it("adds the property set to false", () => {
    const properties: Property[] = [{ type: "property", key: "hermesEnabled", value: "true" }];
    expect(disableDocumentScanner(properties)).toContainEqual({
      type: "property",
      key: KEY,
      value: "false",
    });
  });

  it("turns an existing true into false without adding a second line", () => {
    const result = disableDocumentScanner([{ type: "property", key: KEY, value: "true" }]);
    expect(result.filter((p) => p.type === "property" && p.key === KEY)).toEqual([
      { type: "property", key: KEY, value: "false" },
    ]);
  });

  it("leaves the barcode scanner on", () => {
    const result = disableDocumentScanner([]);
    expect(
      result.some((p) => p.type === "property" && p.key === "expo.camera.barcode-scanner-enabled"),
    ).toBe(false);
  });
});
