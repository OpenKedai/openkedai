/**
 * Guards the rules in CLAUDE.md for packages/core: no dependencies or I/O, no
 * floating-point helpers, and money is only created or computed in src/money.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, ".");

const sourceFiles = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((file) => file.endsWith(".ts") && !/\.(test|testkit)\.ts$/.test(file))
  .map((file) => ({
    file: relative(SRC, join(SRC, file)),
    text: readFileSync(join(SRC, file), "utf8"),
  }));

function offenders(pattern: RegExp, files = sourceFiles): string[] {
  return files.filter(({ text }) => pattern.test(text)).map(({ file }) => file);
}

describe("packages/core purity", () => {
  it("finds the source files", () => {
    expect(sourceFiles.length).toBeGreaterThan(5);
  });

  it("imports only its own modules", () => {
    expect(offenders(/from\s+["'](?!\.)/)).toEqual([]);
    expect(offenders(/import\(|require\(/)).toEqual([]);
  });

  it("uses no floating-point rounding or parsing helpers", () => {
    expect(offenders(/Math\.(round|ceil|trunc)\b|toFixed|toPrecision|parseFloat/)).toEqual([]);
  });

  it("creates and computes money only in the money module", () => {
    const outsideMoney = sourceFiles.filter(({ file }) => !file.startsWith("money"));
    expect(offenders(/\bsen\(|as Money\b|Math\.floor/, outsideMoney)).toEqual([]);
  });
});
