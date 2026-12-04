import { describe, expect, it } from "vitest";
import { SEARCH_TOOLS_BESIDE_MIN_WIDTH, searchToolsBeside } from "./search-row";

describe("searchToolsBeside", () => {
  it("puts the tools under the search on a phone", () => {
    expect(searchToolsBeside(false, 0)).toBe(false);
    expect(searchToolsBeside(false, 1000)).toBe(false);
  });

  it("puts them beside it in a wide product column", () => {
    expect(searchToolsBeside(true, 760)).toBe(true);
    expect(searchToolsBeside(true, SEARCH_TOOLS_BESIDE_MIN_WIDTH)).toBe(true);
  });

  it("puts them under it when a tablet's column is too narrow for both (an iPad in portrait)", () => {
    expect(searchToolsBeside(true, 440)).toBe(false);
    expect(searchToolsBeside(true, SEARCH_TOOLS_BESIDE_MIN_WIDTH - 1)).toBe(false);
  });

  it("follows the window until the column has been measured", () => {
    expect(searchToolsBeside(true, 0)).toBe(true);
  });
});
