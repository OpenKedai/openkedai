import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  BACK_OFFICE_THEME,
  DISPLAY_THEME,
  KITCHEN_THEME,
  type ThemePage,
  themeAttribute,
} from "./lib/theme";

/*
 * The four pages' colours: every token has a light and a dark value, the pairs the pages draw
 * reach WCAG AA in both themes, and no component names a colour directly.
 */

const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries(
    [...body.matchAll(/--ok-([\w-]+):\s*(#[0-9a-f]{6}|oklch\([^)]*\))/g)].map((m) => [m[1], m[2]]),
  );
}

const light = block(":root");
const dark = block(':root:not([data-theme="light"])');

/** Linear sRGB of `#rrggbb` or `oklch(L% C H)` (Tailwind's palette), clipped to sRGB. */
function linear(colour: string): [number, number, number] {
  const oklch = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/.exec(colour);
  if (oklch) {
    const [l, c, h] = [
      Number(oklch[1]) / 100,
      Number(oklch[2]),
      (Number(oklch[3]) * Math.PI) / 180,
    ];
    const [a, b] = [c * Math.cos(h), c * Math.sin(h)];
    const lms = [
      (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
      (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
    ] as const;
    const clip = (v: number) => Math.min(1, Math.max(0, v));
    return [
      clip(4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2]),
      clip(-1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2]),
      clip(-0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2]),
    ];
  }
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(colour.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return [r ?? 0, g ?? 0, b ?? 0];
}

function luminance(colour: string): number {
  const [r, g, b] = linear(colour);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Text tokens and the backgrounds each is drawn on: 4.5:1. */
const TEXT: Record<string, string[]> = {
  ink: [
    "surface",
    "raised",
    "overlay",
    "subtle",
    "sunken",
    "hover",
    "hover-strong",
    "fill",
    "selected",
    "chip",
  ],
  label: ["surface", "raised", "overlay", "subtle", "fill"],
  "ink-soft": ["surface", "raised", "overlay", "subtle", "sunken", "hover", "chip"],
  muted: ["surface", "raised", "overlay", "subtle", "sunken", "hover", "chip"],
  quiet: ["surface", "raised", "overlay", "subtle", "sunken", "hover"],
  primary: ["surface", "raised", "overlay", "subtle", "hover", "primary-soft"],
  "primary-strong": ["surface", "raised", "overlay", "primary-soft", "primary-tint"],
  "on-primary": ["primary", "primary-strong"],
  danger: ["surface", "raised", "overlay", "hover-strong", "danger-soft"],
  "danger-ink": ["danger-soft", "surface", "raised"],
  "danger-deep": ["danger-tint"],
  "on-danger": ["danger-solid"],
  success: ["surface", "raised", "overlay"],
  "success-ink": ["success-soft", "surface", "raised"],
  "success-deep": ["success-tint", "success-soft"],
  "on-success": ["success-solid", "success-solid-strong"],
  warn: ["surface", "raised", "overlay"],
  "warn-deep": ["warn-tint"],
  "on-warn": ["warn-solid"],
  "info-deep": ["info-tint"],
  "on-deep": ["deep"],
  "on-deep-muted": ["deep"],
  "on-deep-faint": ["deep"],
  "on-deep-accent": ["deep"],
  "on-deep-success": ["deep"],
  "on-inverse": ["inverse", "inverse-hover"],
};

/** The edges of controls and the focus ring against what they sit on: 3:1. */
const BOUNDARY: Record<string, string[]> = {
  control: ["surface", "raised", "overlay", "subtle"],
  "danger-edge": ["raised", "overlay"],
  focus: ["surface", "raised", "overlay", "subtle", "sunken"],
};

/**
 * Light keeps the edges it had before dark mode (the maintainer asked that light look exactly as
 * before): fields and secondary buttons are told apart by their white fill and shadow as much
 * as by the edge. Pinned so they can't get fainter; dark meets 3:1.
 */
const LIGHT_EXCEPTIONS: Record<string, number> = {
  "control on surface": 1.5,
  "control on raised": 1.6,
  "control on overlay": 1.6,
  "control on subtle": 1.6,
  "danger-edge on raised": 1.85,
  "danger-edge on overlay": 1.85,
};

describe("theme.css", () => {
  it("gives every token a light and a dark value, and a Tailwind colour", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    for (const name of Object.keys(light)) {
      expect(css, name).toContain(`--color-${name}: var(--ok-${name});`);
    }
  });

  it("has the same dark values for the device's dark and a chosen Dark", () => {
    expect(block(':root[data-theme="dark"]')).toEqual(dark);
  });

  it("keeps QR codes' paper white in both themes", () => {
    expect(light.paper).toBe("#ffffff");
    expect(dark.paper).toBe("#ffffff");
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme", (theme, colours) => {
  const pairs = (table: Record<string, string[]>) =>
    Object.entries(table).flatMap(([fg, backs]) => backs.map((bg) => [fg, bg] as const));

  it.each(pairs(TEXT))("%s text on %s reaches 4.5:1", (fg, bg) => {
    expect(colours[fg], fg).toBeDefined();
    expect(colours[bg], bg).toBeDefined();
    expect(contrast(colours[fg] as string, colours[bg] as string)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(pairs(BOUNDARY))("%s edge on %s reaches 3:1", (fg, bg) => {
    const ratio = contrast(colours[fg] as string, colours[bg] as string);
    const pinned = theme === "light" ? LIGHT_EXCEPTIONS[`${fg} on ${bg}`] : undefined;
    expect(ratio).toBeGreaterThanOrEqual(pinned ?? 3);
  });
});

/** Every source file the pages are built from, but tests. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
  });
}

const PALETTE =
  /\b(?:bg|text|border|ring|outline|divide|from|via|to|fill|stroke|shadow|accent|decoration|caret|placeholder)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|brand)-\d{2,3})\b/g;
const LITERAL = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/gi;

/** Colours that are data, not theme: categories' own colours and a QR code's black on white. */
const ALLOWED_LITERALS: Record<string, number> = {
  "pages/menu/CategoryForm.tsx": 7,
  "ui/QrCode.tsx": 2,
  "lib/guest.ts": 2,
};

describe("components", () => {
  const root = new URL(".", import.meta.url).pathname;
  it.each(sources(root).map((path) => path.slice(root.length)))(
    "%s names no colour directly",
    (file) => {
      const text = readFileSync(join(root, file), "utf8");
      expect(text.match(PALETTE) ?? [], "use a token from theme.css").toEqual([]);
      expect((text.match(LITERAL) ?? []).length).toBe(ALLOWED_LITERALS[file] ?? 0);
    },
  );
});

describe("public/theme.js", () => {
  const script = readFileSync(new URL("../public/theme.js", import.meta.url), "utf8");

  /** Runs the script as a page with `initial` on <html> and `stored` in localStorage would. */
  function run(page: ThemePage, initial: string | null, stored: string | null | Error) {
    let attribute = initial;
    const html = {
      setAttribute: (_: string, value: string) => {
        attribute = value;
      },
      removeAttribute: () => {
        attribute = null;
      },
    };
    runInNewContext(script, {
      document: {
        currentScript: { getAttribute: () => page.key },
        documentElement: html,
      },
      localStorage: {
        getItem: (key: string) => {
          if (stored instanceof Error) throw stored;
          return key === page.key ? stored : null;
        },
      },
    });
    return attribute;
  }

  const pages = [
    ["back office", BACK_OFFICE_THEME, null],
    ["kitchen display", KITCHEN_THEME, "dark"],
    ["customer display", DISPLAY_THEME, "light"],
  ] as const;

  it.each(pages)("the %s's HTML default matches theme.ts", (_name, page, initial) => {
    expect(themeAttribute(page.fallback)).toBe(initial);
    const html = readFileSync(
      new URL(
        `../${page === KITCHEN_THEME ? "kds" : page === DISPLAY_THEME ? "display" : "index"}.html`,
        import.meta.url,
      ),
      "utf8",
    );
    expect(html).toContain(`<script src="/theme.js" data-key="${page.key}"></script>`);
    expect(html.includes(`data-theme="${initial}"`)).toBe(initial !== null);
  });

  it.each(pages)("the %s applies a stored choice as theme.ts would", (_name, page, initial) => {
    expect(run(page, initial, null)).toBe(initial);
    expect(run(page, initial, new Error("refused"))).toBe(initial);
    expect(run(page, initial, "nonsense")).toBe(initial);
    for (const choice of ["system", "light", "dark"] as const) {
      expect(run(page, initial, choice)).toBe(themeAttribute(choice));
    }
  });
});
