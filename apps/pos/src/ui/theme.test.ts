import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { type Palette, palettes, type Scheme } from "./theme";

/*
 * The POS app's colours: every role has a light
 * and a dark value, the pairs the screens draw reach WCAG AA in both themes, and no screen or
 * component names a colour or reaches for one theme's values directly.
 */

type Role = keyof Palette;

/** `#rrggbb` or `rgba(r,g,b,a)` over `under` as linear sRGB. */
function rgb(colour: string, under = "#000000"): [number, number, number] {
  const rgba = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(colour);
  if (rgba) {
    const alpha = Number(rgba[4]);
    const base = rgb(under);
    return [1, 2, 3].map(
      (i, k) => alpha * (Number(rgba[i]) / 255) + (1 - alpha) * (base[k] ?? 0),
    ) as [number, number, number];
  }
  if (!/^#[0-9A-F]{6}$/.test(colour)) throw new Error(`not #RRGGBB: ${colour}`);
  return [1, 3, 5].map((i) => Number.parseInt(colour.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
}

function luminance(colour: string): number {
  const [r, g, b] = rgb(colour).map((v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Text roles and the fills each is drawn on: 4.5:1. */
const TEXT: [Role, Role[]][] = [
  [
    "text",
    [
      "background",
      "surface",
      "overlay",
      "surfaceMuted",
      "selected",
      "primarySoft",
      "dangerSoft",
      "successSoft",
    ],
  ],
  ["textMuted", ["background", "surface", "overlay", "surfaceMuted", "selected"]],
  ["primary", ["background", "surface", "overlay"]],
  ["danger", ["background", "surface", "overlay", "dangerSoft"]],
  ["success", ["background", "surface", "overlay", "successSoft"]],
  ["primaryText", ["primary"]],
  ["onDanger", ["dangerFill"]],
  ["onCamera", ["camera"]],
  ["paperInk", ["paper"]],
];

/** Large or bold text (18 pt, or 14 pt bold) and its fills: 3:1. */
const LARGE_TEXT: [Role, Role[]][] = [["primary", ["primarySoft"]]];

/** Control edges and status lines against what they sit on: 3:1 (WCAG 1.4.11). */
const BOUNDARY: [Role, Role[]][] = [
  ["control", ["surface", "overlay", "background"]],
  ["primary", ["surface", "overlay", "background"]],
  ["danger", ["surface", "overlay", "background"]],
  ["success", ["surface", "overlay", "background"]],
  ["track", ["surface", "overlay", "background"]],
];

/**
 * Light pairs under the bar since before the dark theme: light was asked to stay exactly as it
 * was. Pinned at today's ratio so they can't get fainter (the maintainer may darken them).
 */
const LIGHT_BELOW: Record<string, number> = {
  "control/surface": 1.3,
  "control/overlay": 1.3,
  "control/background": 1.2,
  "track/surface": 1.3,
  "track/overlay": 1.3,
  "track/background": 1.2,
  "success/successSoft": 4.3,
};

function check(scheme: Scheme, pairs: [Role, Role[]][], least: number) {
  const c = palettes[scheme];
  const misses: string[] = [];
  for (const [fore, backs] of pairs) {
    for (const back of backs) {
      const ratio = contrast(c[fore], c[back]);
      const key = `${fore}/${back}`;
      const floor = scheme === "light" && key in LIGHT_BELOW ? LIGHT_BELOW[key] : least;
      if (ratio < (floor ?? least)) misses.push(`${key} ${ratio.toFixed(2)}`);
    }
  }
  return misses;
}

describe("palettes", () => {
  it("give every role a value in both themes", () => {
    expect(Object.keys(palettes.dark).sort()).toEqual(Object.keys(palettes.light).sort());
  });

  it("keep QR codes, barcodes and the camera's backdrop the same in both themes", () => {
    for (const role of ["paper", "paperInk", "camera", "onCamera", "thumb"] as const) {
      expect(palettes.dark[role]).toBe(palettes.light[role]);
    }
    expect(palettes.light.paper).toBe("#FFFFFF");
  });

  for (const scheme of ["light", "dark"] as const) {
    it(`reach 4.5:1 for text in ${scheme}`, () => {
      expect(check(scheme, TEXT, 4.5)).toEqual([]);
    });
    it(`reach 3:1 for large text and control edges in ${scheme}`, () => {
      expect(check(scheme, [...LARGE_TEXT, ...BOUNDARY], 3)).toEqual([]);
    });
  }

  it("step dark's surfaces up: page, then cards, then sheets", () => {
    const d = palettes.dark;
    expect(luminance(d.surface)).toBeGreaterThan(luminance(d.background));
    expect(luminance(d.overlay)).toBeGreaterThan(luminance(d.surface));
    expect(luminance(d.selected)).toBeGreaterThan(luminance(d.surfaceMuted));
  });
});

/** The theme's own files; every other file takes colours from them. */
const THEME_FILES = new Set(["ui/theme.ts", "ui/use-theme.tsx"]);

/**
 * A colour written into a file: hex, rgb()/hsl(), or a named colour as a style value. Shop data
 * (a category's swatch) comes from the catalog, not from source.
 */
const LITERAL =
  /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(|(?:[Cc]olor|tintColor|backgroundColor|borderColor)\s*[:=]\s*\{?\s*["'](?!transparent)[a-z]+["']/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("screens and components", () => {
  const root = new URL("..", import.meta.url).pathname;
  const files = sources(root)
    .map((path) => ({ path, name: relative(root, path) }))
    .filter(({ name }) => !THEME_FILES.has(name));

  it("name no colour: they use the theme's roles", () => {
    const found = files.flatMap(({ path, name }) =>
      readFileSync(path, "utf8")
        .split("\n")
        .map((line, index) => ({ line, at: `${name}:${index + 1}` }))
        .filter(({ line }) => LITERAL.test(line) && !line.trim().startsWith("*"))
        .map(({ line, at }) => `${at}: ${line.trim()}`),
    );
    expect(found).toEqual([]);
  });

  it("take colours for the current theme, never one theme's directly", () => {
    const found = files.flatMap(({ path, name }) => {
      const text = readFileSync(path, "utf8");
      return /\bpalettes\b|\bcolors\.\w|import \{[^}]*\bcolors\b[^}]*\} from/.test(text)
        ? [name]
        : [];
    });
    expect(found).toEqual([]);
  });
});
