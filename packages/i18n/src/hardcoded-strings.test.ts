import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
// TypeScript 7 (our compiler) has no stable library API until 7.1, so the parser comes from 6.
import ts from "typescript6";
import { describe, expect, it } from "vitest";

/**
 * Every user-facing string comes from the catalog (CLAUDE.md), so screens can
 * change language. This scans the POS app's and the back office's components
 * for text written straight into JSX, or into props people read or hear.
 * A line ending in `// i18n-ignore` is skipped, for the rare string that
 * isn't language (a brand name, a sample value).
 */
const ROOT = join(import.meta.dirname, "../../..");
const FOLDERS = ["apps/pos/src", "apps/web/src"];

/** Props whose string values people read (or hear, from a screen reader). */
const TEXT_PROPS = new Set([
  "title",
  "label",
  "placeholder",
  "alt",
  "aria-label",
  "accessibilityLabel",
  "accessibilityHint",
  "headerTitle",
  "tabBarLabel",
  "message",
  "hint",
  "description",
  "confirmLabel",
  "emptyText",
]);

/** Has letters in it, so it's words rather than a symbol like "×" or "·". */
const LETTERS = /\p{L}{2,}/u;
/** A catalog key such as "office.nav.menu", passed on to be translated. */
const KEY = /^[a-z][\w-]*(\.[\w-]+)+$/;
const words = (text: string) => LETTERS.test(text) && !KEY.test(text);
/** Calls that show their first argument: `Alert.alert("…")`, `window.confirm("…")`. */
const SHOWS = /(^|\.)(alert|confirm|prompt)$/;

function files(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith(".tsx") && !entry.name.endsWith(".test.tsx") ? [path] : [];
  });
}

export function hardCodedStrings(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = source.split("\n");
  const found: string[] = [];
  const report = (node: ts.Node, text: string) => {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart());
    if (lines[line]?.includes("i18n-ignore")) return;
    found.push(`${relative(ROOT, path)}:${line + 1} ${JSON.stringify(text.trim())}`);
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && words(node.text)) report(node, node.text);
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(file);
      if (TEXT_PROPS.has(name)) {
        const value = node.initializer;
        const literal = ts.isStringLiteral(value)
          ? value
          : ts.isJsxExpression(value) &&
              value.expression &&
              (ts.isStringLiteral(value.expression) ||
                ts.isNoSubstitutionTemplateLiteral(value.expression))
            ? value.expression
            : undefined;
        if (literal && words(literal.text)) report(node, literal.text);
      }
    }
    // `options={{ title: "…" }}` on Expo Router screens.
    if (
      ts.isPropertyAssignment(node) &&
      TEXT_PROPS.has(node.name.getText(file)) &&
      ts.isStringLiteral(node.initializer) &&
      words(node.initializer.text)
    ) {
      report(node, node.initializer.text);
    }
    if (ts.isCallExpression(node) && SHOWS.test(node.expression.getText(file))) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteralLike(first) && words(first.text)) report(node, first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("user-facing strings", () => {
  it("finds text written straight into JSX", () => {
    const source = `
      const a = <Text>Hello there</Text>;
      const b = <Button label="Save" />;
      const c = <Button label={t("common.save")} aria-label={"Close dialog"} />;
      const d = <Text>{t("x")} · ×</Text>;
      const e = <Image alt="OpenKedai" />; // i18n-ignore
      const f = <Stack.Screen options={{ title: "Orders" }} />;
      const g = [{ label: "office.nav.menu" }];
      Alert.alert("Printer offline");
    `;
    expect(hardCodedStrings(join(ROOT, "x.tsx"), source)).toEqual([
      'x.tsx:2 "Hello there"',
      'x.tsx:3 "Save"',
      'x.tsx:4 "Close dialog"',
      'x.tsx:7 "Orders"',
      'x.tsx:9 "Printer offline"',
    ]);
  });

  it("all come from the catalog in the POS app and the back office", () => {
    const found = FOLDERS.flatMap((folder) =>
      files(join(ROOT, folder)).flatMap((path) =>
        hardCodedStrings(path, readFileSync(path, "utf8")),
      ),
    );
    expect(found).toEqual([]);
  });
});
